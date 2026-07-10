# Sous-projet C1 (modération) — Commandes sans état

> Spec de design du module `moderation` du bot CookieBot.
> Troisième sous-projet du chantier « modération » (priorité 2 de `CLAUDE.md`),
> après les sanctions (A, livré) et mod-logs (B, livré).

## Contexte et portée

A a livré la couche de données des sanctions (`packages/db`, schémas zod).
B a livré l'affichage (`mod-logs`) et le publisher `createSanction()`.
Aujourd'hui **rien n'appelle `createSanction`** : aucun modérateur ne peut créer
de sanction. C1 ferme la chaîne.

C1 livre les commandes **sans état** : `/warn`, `/kick`, `/ban`, `/history`.
Une commande sans état vérifie, agit, enregistre — et n'a rien à défaire plus tard.

**Hors portée, explicitement :**

- `/mute`, `/unmute`, le rôle « Muted », les overwrites de salon, le listener
  `channelCreate`, l'ordonnanceur d'expiration persistant. Le mute est **avec
  état** : il faut le défaire plus tard, donc survivre à un redémarrage. C'est
  le sous-projet **C2**, qui aura son propre spec.
- `/unban`, l'édition ou la suppression d'une sanction.
- Les sanctions progressives automatiques (3 warns → mute) : sous-projet automod.
- Le dashboard.

## Décisions actées

| #   | Question                     | Décision                                                    |
| --- | ---------------------------- | ----------------------------------------------------------- |
| 1   | Mécanisme du mute            | Rôle « Muted » géré par le bot → **reporté en C2**          |
| 2   | Découpage                    | C1 sans état / C2 mute                                      |
| 3   | Qui peut modérer             | Permissions Discord natives (`setDefaultMemberPermissions`) |
| 4   | `/ban` sur un absent         | Oui (hackban), hiérarchie sautée explicitement              |
| 5   | Ordre action/persistance     | Discord d'abord, base ensuite                               |
| 6   | DM à la personne sanctionnée | Oui, best-effort, **avant** l'action                        |
| 7   | Structure                    | Pipeline générique + specs déclaratives                     |

## Rappel des règles non négociables (`CLAUDE.md`)

- **Permissions** : toujours vérifier les permissions ET la hiérarchie de rôles
  avant une action de modération.
- **Erreurs** : jamais de `catch` vide. Toute erreur remonte au logger centralisé.
- **Interactions** : `deferReply()` si le traitement dépasse ~2 s (limite Discord : 3 s).
- **DB** : tout accès passe par `packages/db`. Aucun SQL dans `apps/bot`.
- **Aucun ID codé en dur** (salon, rôle, seuil).
- **Migrations** : aucune. C1 n'altère pas le schéma SQL.

## Architecture

```
apps/bot/src/lib/
└── permissions.ts          # assertCanModerate + ModerationError + ModerationRefusal

apps/bot/src/modules/moderation/
├── index.ts                # Module : 4 commandes, config vide
├── pipeline.ts             # executeSanction(ctx, interaction, spec)
├── specs.ts                # 3 SanctionSpec déclaratives
├── history.ts              # /history — lecture seule, hors pipeline
└── dm.ts                   # tryDm — best-effort, ne lève jamais
```

`permissions.ts` vit dans `lib/` et non dans le module : C2 et l'automod en
auront besoin. C'est un helper pur, sans dépendance au module.

`/history` ne passe pas par le pipeline : c'est une lecture, sans cible à
sanctionner ni hiérarchie à vérifier. L'y forcer tordrait le contrat.

### Le contrat qui rend le pipeline infranchissable

```ts
export interface SanctionOptions {
  deleteMessageDays?: number;
}

export interface SanctionSpec {
  type: SanctionType; // 'warn' | 'kick' | 'ban'
  permission: bigint; // PermissionFlagsBits.*
  requiresPresentMember: boolean; // false pour ban (hackban)
  /** Applique l'effet Discord. Ne persiste rien, ne répond rien. */
  apply(guild: Guild, userId: string, reason: string, opts: SanctionOptions): Promise<void>;
}
```

`apply` ne reçoit **ni `interaction` ni `ctx`**. Une commande ne peut donc ni
répondre à l'interaction, ni écrire en base depuis son verbe d'action : le
pipeline garde le monopole de la séquence. La restriction de signature
transforme une convention en garantie — l'écart devient inexprimable, le
compilateur refuse.

`/warn` a un `apply` vide : l'avertissement _est_ l'enregistrement.

## Le helper de permissions

```ts
export type ModerationRefusal =
  | 'self' // le modérateur se vise lui-même
  | 'bot_self' // la cible est le bot
  | 'guild_owner' // la cible est le propriétaire du serveur
  | 'bot_missing_perm' // le bot n'a pas la permission Discord
  | 'bot_hierarchy' // le rôle du bot n'est pas au-dessus de la cible
  | 'mod_hierarchy'; // le rôle du modérateur n'est pas au-dessus de la cible

export class ModerationError extends Error {
  constructor(readonly refusal: ModerationRefusal) {
    super(refusal);
    this.name = 'ModerationError';
  }
}

/** Lève ModerationError si l'action est interdite. Ne retourne rien. */
export function assertCanModerate(args: {
  guild: Guild;
  moderator: GuildMember;
  target: GuildMember | null; // null = absent du serveur (hackban)
  permission: bigint;
}): void;
```

### Ordre des contrôles (vérifié par les tests)

1. `self` — le modérateur se vise lui-même.
2. `bot_self` — la cible est le bot.
3. **Cible `null`** → on s'arrête ici et on autorise. Aucun rôle, aucune
   hiérarchie à comparer. C'est le **seul** chemin où les contrôles 4-6 sont
   sautés, et il est explicite.
4. `guild_owner` — le propriétaire est intouchable, même pour un admin.
5. `bot_missing_perm`, puis `bot_hierarchy` (via `guild.members.me`).
6. `mod_hierarchy` — sauf si le modérateur est le propriétaire du serveur.

### Deux pièges de discord.js, nommés dans le code

- `comparePositionsTo` renvoie **0** quand deux rôles sont à la même position.
  Un `>= 0` autoriserait un modérateur à bannir un pair. Il faut `> 0`,
  strictement.
- Le **propriétaire du serveur** n'a pas de rôle spécial : sa `roles.highest`
  peut être `@everyone`. Le comparer par position le rendrait bannissable par
  n'importe quel modérateur. D'où le contrôle `guild.ownerId` **avant** toute
  comparaison de rôles.

### Pourquoi lever plutôt que retourner un `Result`

Le pipeline attrape `ModerationError` en un seul `catch` et le traduit en
réponse éphémère. Un `Result` obligerait chaque appelant à se souvenir de le
tester ; un oubli passerait le contrôle en silence. Avec l'exception, l'oubli
fait remonter jusqu'au routeur, qui loggue — un échec bruyant plutôt que muet.

Chaque refus a un message en français destiné au modérateur. Aucun ne révèle
d'information qu'il ne pouvait pas déjà voir.

## Le pipeline

```ts
export async function executeSanction(
  ctx: ModuleContext,
  interaction: ChatInputCommandInteraction,
  spec: SanctionSpec,
): Promise<void>;
```

Séquence, dans cet ordre exact :

1. **`deferReply({ flags: MessageFlags.Ephemeral })`.** Fetch + DM + action +
   insertion dépassent les 3 s de Discord. Éphémère : la réponse ne concerne
   que le modérateur, mod-logs assure la trace publique.
2. **Résoudre la cible.** `guild.members.fetch(userId)`, avec un `catch` qui ne
   rattrape **que** le code Discord `10007` (_Unknown Member_) et renvoie
   `null`. Toute autre erreur remonte. Un `.catch(() => null)` nu confondrait
   « absent » et « Discord est en panne », et bannirait sur une panne réseau.
3. **`assertCanModerate`.** Si `spec.requiresPresentMember` et cible `null`,
   refus avant même l'appel au helper.
4. **`tryDm`.** Avant l'action : après un kick/ban, plus de serveur commun,
   le DM échouerait. Best-effort, retourne `boolean`, ne lève jamais.
5. **`spec.apply(...)`.** Le seul effet Discord.
6. **`db.guild.upsert(guild.id, guild.name)` puis `createSanction(ctx, input)`.**
7. **Répondre** au modérateur, en signalant les dégradations (DM non reçu,
   enregistrement échoué).

### Politique d'échec par étape

| Étape                     | En cas d'échec                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| `deferReply`              | Abandon.                                                                                    |
| fetch de la cible         | Dépend du code : `10007` → `null` ; sinon l'erreur remonte.                                 |
| `tryDm`                   | On continue. Un DM fermé est le cas courant, pas une erreur.                                |
| `spec.apply`              | Abandon. **Rien n'est enregistré.**                                                         |
| upsert + `createSanction` | On continue. Loggue + prévient le modérateur : « sanction appliquée mais non enregistrée ». |

Écrire ces politiques dans le pipeline plutôt que dans chaque commande est tout
l'intérêt de l'option retenue : elles ne peuvent pas diverger.

### Deux dépendances non évidentes

**Clé étrangère.** `sanction.guild_id references guild(id)` (migration
`0002_sanctions.sql`). Insérer une sanction pour un serveur absent de la table
`guild` lève une violation de contrainte. L'upsert de l'étape 6 est
**obligatoire**, et un test doit le prouver — c'est le genre de dépendance
qu'un mock complaisant masque.

**Identifiant.** `createSanctionSchema` exige un `id: string` fourni par
l'appelant ; la migration dit « snowflake Discord ou nanoid ». On utilise
`crypto.randomUUID()` de Node : aucune dépendance à ajouter.

### Pourquoi cet ordre action → persistance

Aucune transaction ne couvre à la fois PostgreSQL et l'API Discord.

- Enregistrer d'abord, puis échouer le ban → sanction fantôme dans `/history`,
  et mod-logs a **déjà** publié l'embed via Redis. Irrattrapable.
- Bannir d'abord, puis échouer l'insertion → membre banni sans trace. Loggué,
  signalé au modérateur.

On choisit la seconde : **`/history` ne ment jamais par excès.** Une sanction
peut manquer à l'historique ; aucune n'y figure sans avoir eu lieu.

## Surface des commandes

Toutes les permissions passent par `setDefaultMemberPermissions` : Discord
cache la commande aux non-habilités et refuse l'appel côté serveur. Ni config,
ni table, ni ID codé en dur.

| Commande | Permission        | Cible absente | `apply`                    | Options                         |
| -------- | ----------------- | ------------- | -------------------------- | ------------------------------- |
| `/warn`  | `ModerateMembers` | non           | _(vide)_                   | `user`, `reason`                |
| `/kick`  | `KickMembers`     | non           | `member.kick(reason)`      | `user`, `reason`                |
| `/ban`   | `BanMembers`      | **oui**       | `guild.bans.create(id, …)` | `user`, `reason`, `delete_days` |

- `reason` est **obligatoire** partout — un log de modération sans motif ne vaut
  rien — et borné à 1–500 caractères par `createSanctionSchema`.
- `delete_days` : entier 0–7, plafond de l'API Discord, déjà encodé dans le zod.

`/history` : `setDefaultMemberPermissions(ModerateMembers)` — l'historique des
sanctions d'un membre n'est pas public. Option `user`, réponse éphémère,
`db.sanction.listByUser(guildId, userId, 10)`. Un embed liste les 10 dernières
sanctions (type, date, motif tronqué, modérateur mentionné). « Aucune sanction »
si la liste est vide.

`guild.members.me` peut être `null` si le cache du bot n'est pas peuplé. Le
helper traite ce cas comme `bot_missing_perm` : sans certitude sur ses propres
permissions, le bot refuse d'agir.

### Config du module

`configSchema: z.object({})`, `defaultConfig: {}`. Le module n'a **aucune**
config : les permissions viennent de Discord, le salon de logs appartient à
mod-logs. Un module ne lit jamais la config d'un autre.

## Tests

Le pipeline concentre le risque, donc il concentre les tests. Pas de test de
bout en bout avec un vrai client Discord — trop coûteux, cohérent avec A et B.

### `apps/bot/src/lib/permissions.test.ts` — 10 tests

- Un test par valeur de `ModerationRefusal` (6).
- Le chemin autorisé (1).
- **Pair à position égale** : `comparePositionsTo` renvoie 0 → refus. Teste la
  frontière `> 0` contre `>= 0` (1).
- **Propriétaire sans rôle élevé** : `roles.highest` = `@everyone` → refus par
  `guild_owner`, jamais par comparaison de position (1).
- **Cible absente** : saute la hiérarchie, mais **pas** les contrôles `self` et
  `bot_self` (1).

### `apps/bot/src/modules/moderation/pipeline.test.ts` — 8 tests

- `deferReply` appelé en premier.
- DM tenté **avant** `apply` — vérifie un **ordre**, pas une présence.
- DM en échec n'empêche pas la sanction.
- `apply` en échec → `createSanction` jamais appelé.
- Insertion en échec → action Discord faite, modérateur prévenu, pas d'exception.
- `db.guild.upsert` appelé **avant** `createSanction`.
- `requiresPresentMember: true` + cible absente → refus.
- Fetch échouant sur un code ≠ `10007` → l'erreur remonte.

### `apps/bot/src/modules/moderation/specs.test.ts` — 3 tests

Chaque `apply` appelle la méthode discord.js attendue ; celui de `/warn`
n'appelle rien.

**Total : 21 nouveaux tests.**

Deux d'entre eux visent des bugs **déjà rencontrés dans ce projet** : « DM tenté
avant `apply` » vérifie un ordre (la classe d'erreur du round-trip JSON de
mod-logs), et « pair à position égale » teste une frontière stricte (là où le
prédicat tautologique de `roles_added` s'était logé). Écrire les tests contre
l'historique des pannes vaut mieux que contre l'intuition.

## Fichiers

**Créés**

```
apps/bot/src/lib/permissions.ts
apps/bot/src/lib/permissions.test.ts
apps/bot/src/modules/moderation/index.ts
apps/bot/src/modules/moderation/pipeline.ts
apps/bot/src/modules/moderation/pipeline.test.ts
apps/bot/src/modules/moderation/specs.ts
apps/bot/src/modules/moderation/specs.test.ts
apps/bot/src/modules/moderation/history.ts
apps/bot/src/modules/moderation/dm.ts
```

**Modifiés**

- `README.md` : `moderation` dans la section modules.

Aucune migration. Aucun changement dans `packages/db` ni `packages/shared`.

## Limites documentées

- Un `/ban` sur un utilisateur absent ne vérifie aucune hiérarchie : par
  construction, il n'y en a pas. Un modérateur peut donc bannir par
  identifiant quelqu'un qui, s'il était présent, serait au-dessus de lui.
  Discord se comporte de même. Accepté.
- Une sanction peut manquer à l'historique si l'insertion échoue après l'action
  Discord. Loggué et signalé, jamais silencieux. Une file de réessai
  persistante est hors périmètre (elle exigerait worker + idempotence).
- Le DM part avant l'action : si l'action échoue ensuite, la personne a été
  prévenue à tort. Rare, loggué.
