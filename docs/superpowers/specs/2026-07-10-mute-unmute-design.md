# C2 — Mute & Unmute (sanction avec état)

> Spécification de conception. Pour l'implémentation task-by-task, voir le plan
> dérivé : `docs/superpowers/plans/2026-07-10-mute-unmute.md`.

## Objectif

Livrer `/mute` et `/unmute` dans le module `moderation`. Le mute est une
sanction **avec état** : la cible reste sur le serveur, et le bot doit savoir
_quand_ lever l'effet. C'est la différence structurante avec C1 (`/warn`,
`/kick`, `/ban`) : on ne peut pas se contenter d'« appliquer » et oublier.

## Décisions cadres

| Question                  | Réponse                                            | Raison                                                                               |
| ------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Mécanisme Discord         | Rôle muet configurable par serveur                 | Source de vérité = table sanction, pas de plafond 28 j, compatible avec rôles custom |
| Durée                     | 1 s à 1 an (31 536 000 s)                          | Cohérent avec contrainte CHECK `sanction_mute_has_duration`                          |
| Format durée              | Chaîne relative `1h30m`                            | Expressif, court à taper, parsing pur                                                |
| Expiration                | Sweep périodique (boot + 5 min)                    | Redémarrage-safe, pas de dépendance worker                                           |
| `/unmute` sans mute actif | Refus français                                     | Sémantique claire : `/unmute` lève un mute, n'est pas idempotent                     |
| Re-mute                   | Remplace l'ancien (nouvelle ligne)                 | `/history` reflète la chronologie, l'ancien mute est tracé comme expiré              |
| Config                    | `{ mutedRoleId: string \| null }` par module/guild | Modifiable depuis le dashboard, `null` = pas configuré                               |
| Permissions               | `ModerateMembers`                                  | Natif Discord, cohérent avec `/warn`                                                 |

## Architecture

### Fichiers (nouveaux, sauf refactor)

| Fichier                                          | Rôle                                                                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `apps/bot/src/modules/moderation/config.ts`      | `moderationConfigSchema` (zod) et son type inféré                                                                          |
| `apps/bot/src/modules/moderation/duration.ts`    | `parseDuration(input: string): number`, erreurs `DurationParseError`, `DurationOutOfRangeError`                            |
| `apps/bot/src/modules/moderation/muteService.ts` | `MuteService.apply`, `MuteService.remove`, `sweepExpired` (non exporté par défaut, exposé via `handleMute`/`handleUnmute`) |
| `apps/bot/src/modules/moderation/sweeper.ts`     | `createMuteSweeper(deps)` → `{ start, sweepOnce }`                                                                         |

### Fichiers modifiés

| Fichier                                         | Changement                                                                                            |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `apps/bot/src/modules/moderation/index.ts`      | `configSchema` non vide, 2 nouvelles commandes, `init(ctx)` qui démarre le sweeper                    |
| `apps/bot/src/modules/moderation/index.test.ts` | +6 tests : 2 commandes listées, `setDefaultMemberPermissions`, config snowflake regex, default `null` |
| `apps/bot/src/lib/permissions.ts`               | Extraction de `fetchTarget` (5 lignes) pour partage avec `muteService`                                |
| `apps/bot/src/modules/moderation/pipeline.ts`   | Import de `fetchTarget` depuis `lib/permissions.ts` (réorganisation, comportement inchangé)           |

### Refactor de `fetchTarget`

`fetchTarget(guild, userId): Promise<GuildMember | null>` quitte
`pipeline.ts` pour `lib/permissions.ts`. C'est un util de fetch ciblé qui
appartient à la couche permissions, pas au pipeline de sanction. Aucun
changement de comportement ; les 11 tests de `pipeline.test.ts` doivent
rester verts sans modification.

## Format de durée

Chaîne de segments `[nombre][lettre]` collés, **sans espace**. Chaque lettre
est une unité :

| Lettre | Unité         | Secondes   |
| ------ | ------------- | ---------- |
| `s`    | seconde       | 1          |
| `m`    | minute        | 60         |
| `h`    | heure         | 3 600      |
| `d`    | jour          | 86 400     |
| `w`    | semaine       | 604 800    |
| `o`    | mois (30 j)   | 2 592 000  |
| `y`    | année (365 j) | 31 536 000 |

`m` = minute, pas mois. Lettre `o` pour le mois (zéro), pas ambiguïté.

### Règles de validation

- Au moins un segment.
- Chaque segment : entier ≥ 1, suivi d'exactement une lettre reconnue.
- Lettres inconnues → `DurationParseError`.
- Total > 31 536 000 s → `DurationOutOfRangeError`.
- Total < 1 s → `DurationOutOfRangeError`.
- Chaîne vide, segment sans nombre, nombre sans lettre, nombre négatif,
  décimale → `DurationParseError`.
- Pas d'espace, pas de virgule, pas de point.

### Exemples

| Entrée    | Secondes   | Verdict                      |
| --------- | ---------- | ---------------------------- |
| `1h30m`   | 5 400      | ✅                           |
| `7d`      | 604 800    | ✅                           |
| `2w`      | 1 209 600  | ✅                           |
| `1y`      | 31 536 000 | ✅ (= plafond)               |
| `1y1s`    | 31 536 001 | ❌ `DurationOutOfRangeError` |
| `30`      | —          | ❌ `DurationParseError`      |
| `1.5h`    | —          | ❌ `DurationParseError`      |
| `` (vide) | —          | ❌ `DurationParseError`      |
| `5x`      | —          | ❌ `DurationParseError`      |

### Bornes doublonnées

`MuteService.apply` revérifie `1 ≤ durationSeconds ≤ 31 536 000` même si
`parseDuration` le garantit. C'est `createSanctionSchema` qui fait foi au
niveau DB, mais la double vérification explicite sert d'assertion lisible et
de défense en profondeur.

## MuteService

Service interne au module. Reçoit ses dépendances par injection pour être
testable sans Discord. Pas exporté : seul le module l'utilise, via les
handlers `handleMute`/`handleUnmute` et le sweeper.

```ts
interface MuteDeps {
  ctx: ModuleContext;
  getConfig(guildId: string): Promise<ModerationConfig>;
  now(): Date;
  fetchGuild(guildId: string): Promise<Guild | null>;
}
```

### `apply(deps, args)` — `/mute` + re-mute

```
args = { guildId, targetUserId, moderatorId, durationSeconds, reason }
```

Séquence :

1. `getConfig(guildId)` → si `mutedRoleId` est `null`, refus français :
   « Configure un rôle muet dans le dashboard. ».
2. Récupère le `GuildMember` cible via `fetchTarget` (C1 helper, maintenant
   dans `lib/permissions`). Code 10007 → refus « pas membre du serveur ».
3. `assertCanModerate({ permission: ModerateMembers })` (C1).
4. Cherche un mute actif via `ctx.db.sanction.findActiveMute(guildId,
targetUserId)` :
   - **Trouvé** : on insère une ligne de _clôture_ — `id = randomUUID()`,
     `type = 'mute'`, `duration_seconds = 1`, `expires_at = now() - 1ms`.
     Sémantiquement « cet ancien mute a expiré ». La trace reste : un modo
     peut voir dans `/history` qu'un mute a été remplacé. La valeur
     `now() - 1ms` est volontairement _strictement inférieure_ à `now()` :
     `findActiveMute` (test `expires_at > now()`) la traite immédiatement
     comme expirée, ce qui correspond à la sémantique « l'ancien mute n'est
     plus actif, le nouveau prend le relais ».
   - **Absent** : pas de ligne de clôture.
5. `expiresAt = deps.now() + durationSeconds * 1000`.
6. Si `target.roles.cache.has(mutedRoleId)` est `true` (cas rare, race
   condition), on ne re-ajoute pas. Sinon `target.roles.add(mutedRoleId,
reason)`.
7. `ctx.db.guild.upsert(guildId, guildName)` puis `createSanction(ctx, ...)`
   avec `type: 'mute'`, `durationSeconds`, `expiresAt`.
8. Retourne la `Sanction` créée.

**Ordre : action Discord _avant_ persistance**, comme le pipeline C1. Si
`roles.add` échoue, rien en base. Si la persistance échoue ensuite : rôle
ajouté, sanction non enregistrée → log error + signal au modérateur.

**DM : pas de DM pour un mute.** Le membre reste sur le serveur, voit son
rôle, comprendra.

### `remove(deps, args)` — `/unmute`

```
args = { guildId, targetUserId, moderatorId, reason? }
```

Séquence :

1. `ctx.db.sanction.findActiveMute(guildId, targetUserId)` → si `null`,
   refus français : « Aucun mute actif pour cette personne. ».
2. Récupère le `GuildMember` (si la cible a quitté, on continue : on ne
   peut juste pas retirer le rôle).
3. `assertCanModerate({ permission: ModerateMembers })` (C1).
4. Si le membre existe et a le rôle : `target.roles.remove(mutedRoleId,
reason)`. Si le rôle est déjà absent : log info (« rôle déjà absent, on
   clôt quand même »).
5. **Aucune insertion en base.** La trace historique reste la ligne mute
   d'origine, avec son `expires_at` initial inchangé.
6. Retourne la `Sanction` qui a été levée (pour le log et la réponse au modo).

`/unmute` n'insère rien : c'est un retrait, pas une sanction. Le retrait du
rôle est observable par `mod-logs` via le listener `guildMemberUpdate` qui
poste déjà un embed « rôle retiré ».

### `sweepExpired(deps)` — sweeper périodique

Lecture :

```sql
SELECT id, guild_id, user_id
FROM sanction
WHERE type = 'mute'
  AND expires_at <= now()
  AND expires_at > now() - interval '1 day'  -- anti-doublon avec les anciennes
ORDER BY expires_at ASC
LIMIT 100
```

`LIMIT 100` par tick pour éviter de bloquer si la base a pris du retard. La
fenêtre `expires_at > now() - 1 day` évite de re-scanner des mutes
historiques anciens déjà sweepés plusieurs fois (la trace reste, mais on ne
retente pas le retrait pour rien).

Pour chaque ligne :

1. `fetchGuild(guildId)` → si `null` (bot kicked), log warn + skip.
2. `getConfig(guildId)` → si `mutedRoleId` est `null`, log warn (« mute
   expiré mais pas de config pour lever ») + skip.
3. `guild.members.fetch(userId)` :
   - succès + `roles.cache.has(mutedRoleId)` → `roles.remove`. Si le
     `remove` échoue, log error, ne boucle pas.
   - succès + rôle absent → log info (« mute expiré, rôle déjà absent »).
   - code 10007 → log info (« mute expiré, membre parti »), pas d'erreur.
   - autre erreur → log error, skip.

`/unmute` et le sweeper partagent le code de « lever un rôle muet » via un
helper privé `removeMuteRole(guild, roleId, userId, logger)`.

## Sweeper

```ts
function createMuteSweeper(deps: MuteDeps): {
  start: () => void;
  sweepOnce: () => Promise<number>;
};
```

`start` lance `setInterval(() => tick(), 5 * 60_000)`. Le `setInterval`
n'est pas `unref`-ed : il bloque `process.exit()` — au SIGINT, le sweep en
cours finit avant la mort du process.

5 minutes est hardcodé. Pas de paramètre de configuration ; un module
config n'a pas besoin d'être exposé pour C2.

`init(ctx)` du module :

```ts
init: async (ctx) => {
  const deps = makeMuteDeps(ctx);
  const sweeper = createMuteSweeper(deps);
  await sweeper.sweepOnce(); // rattrapage au boot
  sweeper.start();
  ctx.logger.info('Sweeper de mutes démarré (intervalle 5 min)');
};
```

## Commandes

### `/mute`

```ts
{
  name: 'mute',
  data: new SlashCommandBuilder()
    .setName('mute')
    .setDescription('Mute un membre pour une durée donnée')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('user').setDescription('Membre à muter').setRequired(true))
    .addStringOption((o) =>
      o
        .setName('duration')
        .setDescription("Durée de l'exclusion (ex: 1h30m, 7d, 2w, 1y)")
        .setRequired(true)
        .setMinLength(1)
        .setMaxLength(32),
    )
    .addStringOption((o) =>
      o
        .setName('reason')
        .setDescription('Motif de la sanction')
        .setRequired(true)
        .setMaxLength(500),
    )
    .toJSON(),
  execute: (ctx, i) => handleMute(ctx, i),
}
```

### `/unmute`

```ts
{
  name: 'unmute',
  data: new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('Lève le mute actif d’un membre')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName('user').setDescription('Membre à démuter').setRequired(true))
    .addStringOption((o) =>
      o
        .setName('reason')
        .setDescription('Raison (optionnel, loggée)')
        .setRequired(false)
        .setMaxLength(500),
    )
    .toJSON(),
  execute: (ctx, i) => handleUnmute(ctx, i),
}
```

### `handleMute(ctx, interaction)`

1. `guild` null → réponse éphémère « serveur uniquement ».
2. `deferReply({ flags: Ephemeral })` : la réponse ne concerne que le modo.
3. `targetUser = interaction.options.getUser('user', true)`.
4. `durationStr = interaction.options.getString('duration', true)`.
5. `reason = interaction.options.getString('reason', true)`.
6. `parseDuration(durationStr)` :
   - `DurationParseError` → réponse « format invalide » avec aide courte.
   - `DurationOutOfRangeError` → réponse « durée hors bornes (1 s à 1 an) ».
7. Récupère la cible via `fetchTarget` (C1).
8. `assertCanModerate({ permission: ModerateMembers })`.
9. Appelle `muteService.apply({...}, args)`.
10. Réponse éphémère : « Membre muté jusqu'à `<t:expiresAt:R>`. » ou
    message d'erreur localisé.

### `handleUnmute(ctx, interaction)`

1. `guild` null → réponse éphémère « serveur uniquement ».
2. `deferReply({ flags: Ephemeral })`.
3. `targetUser = interaction.options.getUser('user', true)`.
4. `reason = interaction.options.getString('reason')` (optionnel).
5. Récupère la cible via `fetchTarget` (peut être `null` ; OK).
6. `assertCanModerate({ permission: ModerateMembers })`.
7. Appelle `muteService.remove({...}, args)`.
8. Réponse éphémère : « Mute levé. » ou message d'erreur localisé.

## Config schema

```ts
const configSchema = z.object({
  mutedRoleId: z
    .string()
    .regex(/^\d{17,20}$/)
    .nullable(),
});
type ModerationConfig = z.infer<typeof configSchema>;
```

Le regex snowflake (17-20 chiffres) rejette les erreurs de saisie sans
dépendre d'un appel Discord. `null` par défaut, modifiable par serveur
depuis le dashboard. `defaultConfig: { mutedRoleId: null }`.

C'est la **première config non vide** du module `moderation`. C1 laissait
le module vide (permissions Discord + salon de logs ailleurs). C2 a besoin
de l'ID du rôle muet ; cette information ne peut pas vivre dans le bot
(déploiement multi-serveur), pas dans Discord comme un attribut universel
(pas d'attribut natif), pas dans `packages/shared` (variable par guild).
Reste `GuildConfig` JSON typé par module, et c'est ce que la config schema
sert à valider.

## Tests

| Fichier                        | Quoi                                                                                                                                                                 | ~Tests |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `duration.test.ts`             | Parseur pur, table de cas                                                                                                                                            | 20     |
| `muteService.test.ts`          | `apply` / `remove` / `sweepExpired` avec `MuteDeps` mocké. Cible absente, config `null`, re-mute (clôture de l'ancien), refus de permission, échec Discord, échec DB | 14     |
| `index.test.ts` (étendu)       | 2 nouvelles commandes listées, `setDefaultMemberPermissions`, schema, default `null`, snowflake regex                                                                | +6     |
| `sweeper.test.ts`              | `sweepOnce` traite les expirés, ignore les valides, skip si bot kicked                                                                                               | 4      |
| `pipeline.test.ts` (réutilisé) | Vérifier que `fetchTarget` extrait continue de fonctionner ; aucun test à modifier                                                                                   | 0      |

### Mutation tests prévus

Pour chaque test d'ordre :

- `apply` : retirer le `roles.add` → test « rôle ajouté » échoue.
- `apply` : déplacer `upsert` après `createSanction` → test
  « upsert AVANT createSanction » échoue.
- `remove` : ne pas appeler `roles.remove` → test « rôle retiré » échoue.
- `sweepExpired` : changer la condition `expires_at <= now()` en `>=` → test
  « ignore les mutes valides » échoue.

## Observabilité

Logs pino structurés, ajoutés au logger centralisé :

| Event                              | Level   | Champs                                                         |
| ---------------------------------- | ------- | -------------------------------------------------------------- |
| Mute appliqué                      | `info`  | `{ guildId, userId, moderatorId, durationSeconds, expiresAt }` |
| Re-mute (écrasement)               | `info`  | `{ previousMuteId, newMuteId }`                                |
| `/unmute` réussi                   | `info`  | `{ muteId, userId, moderatorId }`                              |
| Sweep tick                         | `info`  | `{ count }`                                                    |
| Mute expiré levé                   | `debug` | `{ muteId, guildId, userId }`                                  |
| Échec Discord `roles.add/remove`   | `error` | `{ error, op, guildId, userId, roleId }`                       |
| Mute expiré, bot pas dans la guild | `warn`  | `{ guildId, userId }`                                          |
| Mute expiré, config absente        | `warn`  | `{ guildId, userId, sanctionId }`                              |

Aucune modification de `mod-logs` : le retrait du rôle muet est déjà
capturé par le listener `guildMemberUpdate` existant. Pas d'event métier
métier à émettre côté C2 : la création passe par `createSanction` (déjà
publié sur Redis) et la levée n'est qu'un changement de rôle, déjà tracé.

## Limites documentées

- **Latence d'expiration = 5 min** (sweep). Un bot down 6 h rattrape au
  boot via `sweepOnce()`.
- **Pas de pagination** sur le sweep : `LIMIT 100` par tick. En cas
  d'arriéré massif, le rattrapage prend du temps, mais aucune urgence.
- **Rôle supprimé manuellement** : `roles.add` jette si l'ID n'existe pas.
  Le modo voit une erreur Discord. Loggué. Acceptable.
- **Membre qui a quitté** : `/unmute` ne peut pas retirer le rôle d'un
  ex-membre. `findActiveMute` continue à signaler la sanction active
  jusqu'à expiration. Acceptable ; c'est la trace.
- **Mute 1 s** est techniquement valide. Pas d'anti-footgun : un modo
  distrait qui tape `1s` mute 1 s. Le format est explicite, le modo voit
  la confirmation avec horodatage relatif (`<t:R>` Discord).

## Hors périmètre (volontairement)

- Mute permanent (illimité) : c'est un `ban`. Le schéma DB l'interdit
  (contrainte `sanction_mute_has_duration`), on ne le permet pas en
  applicatif non plus.
- Mute par timeout natif Discord (28 j max) : on a choisi le rôle muet,
  l'autre option n'est pas dans le code.
- Anti-double-mute avec report de durée : le re-mute remplace, il ne
  prolonge pas. Un modo qui veut « 30 min de plus » doit calculer la
  nouvelle durée totale.
- Dashboard UI : C2 rend la donnée configurable ; le dashboard qui
  expose le champ est dans un autre sous-projet.
