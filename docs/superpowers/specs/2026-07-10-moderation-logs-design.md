# Sous-projet B (modération) — Mod-Logs

> Spec de design pour le module `mod-logs` du bot Discord CookieBot.
> Il s'agit du deuxième sous-projet du chantier « modération » (priorité 2 de
> `CLAUDE.md`), après les sanctions (sous-projet A, livré).

## Contexte et portée

`mod-logs` est un module standard du bot qui poste des embeds dans un salon
configuré par guild, à l'occasion de :

- 5 events Discord natifs : `messageDelete`, `messageUpdate`,
  `guildMemberAdd`, `guildMemberRemove`, `guildMemberUpdate` ;
- la création d'une sanction par le sous-projet A (notifications inter-modules).

**Hors portée** : logs d'erreurs du bot (canal de logs centralisé, distinct),
logs de mod-command, audit d'admin, agrégations / statistiques sur les logs.
Ces points sont des sous-projets distincts.

## Rappel des règles non négociables (extraits de `CLAUDE.md`)

- **SQL** : tagged templates `postgres.js`, jamais de concaténation.
- **DB** : tout accès passe par `packages/db`. Le module n'ouvre jamais sa
  propre connexion et n'écrit jamais de SQL dans `apps/bot`.
- **Erreurs** : pas de `catch` vide. Toute erreur remonte au logger centralisé.
- **Modération** : toujours vérifier les permissions et la hiérarchie de rôles
  avant une action.
- **Tokens** : ne jamais logger un token (ni dans les embeds, ni dans les
  logs structurés).
- **Migrations** : aucune (ce sous-projet n'altère pas le schéma SQL).

## Architecture

### Composant nouveau

`apps/bot/src/modules/mod-logs/` (1 module autonome suivant la convention
Module). Pas de service partagé supplémentaire, pas de migration SQL.

```
apps/bot/src/modules/mod-logs/
├── index.ts          # Module mod-logs + configSchema + defaultConfig
├── embeds.ts         # Builders purs pour les 9 variantes d'embed
├── embeds.test.ts    # 9 tests sur les builders
├── listener.ts       # Souscription Redis cookiebot:sanctions:created
├── listener.test.ts  # 4 tests sur le gating (enabled, logChannelId, erreur)
└── events.ts         # 5 handlers AnyRoutableEventHandler (events natifs)
```

### Câblage avec A (sanctions)

Le seul point de contact entre A et B est un `redis.publish` posé *après* un
`db.sanction.create()` réussi. La publication envoie la `Sanction` complète
sérialisée en JSON, dans le channel Redis `cookiebot:sanctions:created`.

- A n'importe pas B.
- B n'importe pas A.
- B ne relit pas la DB pour afficher la sanction reçue par pub/sub.

### Multi-instance

Redis pub/sub est fan-out. Si plusieurs instances du bot tournent
(Horde, multi-shard), chacune reçoit la notif et posterait un embed
en double. Mitigation par sharding déterministe :

- Variables d'env : `GUILD_SHARD_INDEX` (défaut `0`), `GUILD_SHARD_COUNT`
  (défaut `1`).
- Le publisher ajoute au payload `shardIndex = parseInt(sanction.guildId) % GUILD_SHARD_COUNT`
  (hash trivial stable, les snowflakes Discord sont des entiers).
- Le subscriber `mod-logs` lit son propre index via `parseInt(env.GUILD_SHARD_INDEX)`
  et ne poste que si `payload.shardIndex === myIndex`.

En single-instance (cas actuel, défaut), `GUILD_SHARD_COUNT = 1`, donc tout
guildId modulo 1 = 0, donc l'instance 0 reçoit tout. Pas de double-post.

**Limite documentée** : changer `GUILD_SHARD_COUNT` à chaud redistribue
certaines guilds vers un autre shard ; les sanctions de ces guilds ne sont
plus logguées par l'ancienne instance tant qu'une nouvelle sanction n'est pas
créée. Acceptable pour un bot communautaire de cette taille.

## Configuration du module

Le module est activable/désactivable par guild via la table `guild_module_state`
(comportement standard de la convention Module).

Sa config est stockée dans la colonne JSON de `guild_config` sous la clé
implicite du module. Schéma zod dans `packages/shared/src/modLogs.ts` :

```ts
import { z } from 'zod';

// Snowflake Discord : 17 à 20 chiffres décimaux.
const snowflakeRegex = /^\d{17,20}$/;

export const modLogsConfigSchema = z.object({
  logChannelId: z.string().regex(snowflakeRegex, 'snowflake Discord invalide').nullable(),
});

export type ModLogsConfig = z.infer<typeof modLogsConfigSchema>;

export const modLogsDefaultConfig: ModLogsConfig = {
  logChannelId: null,
};
```

`logChannelId: null` signifie que l'envoi est désactivé sans désactiver le
module (le module reste togglé, prêt à être reconfiguré).

`logChannelId: string` doit matcher le regex snowflake au parse. Aucune
vérification d'existence du salon à la configuration (coût API + cache à
invalider). Si le salon n'existe plus ou n'est plus accessible, la première
erreur d'envoi est attrapée, loggée, et les envois suivants retentent
(normalement en vain jusqu'à reconfiguration).

## Comportement par event

Schéma commun à tous les embeds :

- `author` : `name = displayName`, `icon_url = avatar`, à plat dans le footer
  (Discord n'autorise pas d'auteur utilisateur hors webhook).
- `title` : verbe d'action court, une ligne.
- `description` : ligne de contexte (`#salon`, lien vers le message si encore
  accessible, mention du sujet).
- `fields` : 1 à 4 champs inline.
- `footer.text` : `idUser • idChannel • idGuild`.
- `timestamp` : `Date` Discord (rendu auto en fuseau local du lecteur).
- `color` : entier ARGB, un par type d'event ou de sanction.

Liste exhaustive :

| event / sanction         | title                      | color   | fields                                                                 |
| ------------------------ | -------------------------- | ------- | ---------------------------------------------------------------------- |
| `messageDelete`          | Message supprimé           | `#ED4245` | auteur, salon, longueur (caractères), date d'envoi                  |
| `messageUpdate`          | Message modifié           | `#FAA61A` | auteur, salon, longueur avant / après, lien                       |
| `guildMemberAdd`         | Membre arrivé              | `#57F287` | compte créé le, rejoin date                                       |
| `guildMemberRemove`      | Membre parti               | `#99AAB5` | rejoin date, top 5 rôles au départ                                |
| `guildMemberUpdate`      | Membre modifié            | `#FEE75C` | type de changement (surnom / rôles / timeout), valeur(s)          |
| sanction `warn`          | Sanction : avertissement   | `#FEE75C` | modérateur, raison                                                |
| sanction `mute`          | Sanction : mute            | `#FAA61A` | modérateur, raison, durée, expire le                              |
| sanction `kick`          | Sanction : expulsion       | `#ED4245` | modérateur, raison                                                |
| sanction `ban`           | Sanction : bannissement    | `#992D22` | modérateur, raison, suppression de messages (jours)               |

`guildMemberUpdate` est filtré : on ne loggue que les changements de surnom,
de rôles, ou de timeout. Boost, changement d'avatar de guilde, et autres
changements non liés à la modération sont **ignorés** par ce module.

## Contenu des messages

Conformément à la décision Q6, **aucun embed ne contient le contenu textuel
d'un message** (`messageDelete` / `messageUpdate` ne logguent que les
métadonnées). Seule la longueur en caractères est exposée.

Justification : le contenu d'un message supprimé peut contenir des données
sensibles (token partagé en DM, PII, contenu généré par un autre utilisateur).
La traçabilité de l'action (qui/quand/où) reste l'objet réel d'un log de
modération.

Aucun embed ne contient de pièce jointe, ni d'URL de pièce jointe.

## Souscription Redis (handler `init`)

`mod-logs` implémente `init(ctx: ModuleContext<ModLogsConfig>)` :

```ts
await ctx.redis.subscribe('cookiebot:sanctions:created', (raw) => {
  const payload = JSON.parse(raw) as SanctionCreatedPayload;
  if (payload.shardIndex !== myShardIndex) return;
  if (!(await isEnabled(ctx, payload.guildId))) return;
  await postEmbed(ctx, payload.guildId, buildSanctionEmbed(payload.sanction));
});
```

`myShardIndex` est capturé au moment de `init` via `parseInt(env.GUILD_SHARD_INDEX)`.

`isEnabled` interroge `ctx.config.get(guildId)` puis vérifie `logChannelId !== null`.

## Tests

Stratégie alignée sur A : tests unitaires par couche, pas de test E2E (Discord
mock trop coûteux pour le gain).

### 1. Zod config (packages/shared/src/modLogs.test.ts) — 8 tests

- `logChannelId` valide (17 chiffres) → OK
- `logChannelId` invalide (trop court) → erreur
- `logChannelId` invalide (trop long) → erreur
- `logChannelId` invalide (lettres) → erreur
- `logChannelId: null` → OK
- `logChannelId: ''` → erreur
- `defaultConfig` est conforme au schéma (parse sans erreur)
- round-trip : `parse(JSON.stringify(defaultConfig))` redonne la même valeur

### 2. Builders d'embed (apps/bot/src/modules/mod-logs/embeds.test.ts) — 9 tests

Pour chaque variante, vérifier `title`, `color`, et présence d'au moins un
champ clé.

- `messageDelete` : title "Message supprimé", color `#ED4245`
- `messageUpdate` : title "Message modifié"
- `guildMemberAdd` : title "Membre arrivé"
- `guildMemberRemove` : title "Membre parti"
- `guildMemberUpdate` : title "Membre modifié", sous-titre selon type
- `warn` : title "Sanction : avertissement"
- `mute` : title "Sanction : mute", champ "Durée"
- `kick` : title "Sanction : expulsion"
- `ban` : title "Sanction : bannissement", champ "Suppression"

### 3. Gating (apps/bot/src/modules/mod-logs/listener.test.ts) — 4 tests

Avec un `ctx` mocké (client, redis, config, db), un payload de sanction
valide, et un `myShardIndex = 0` :

- module activé + `logChannelId` set + bon shard → `client.sendMessage` appelé 1× avec le bon embed
- module activé + `logChannelId` null → `client.sendMessage` non appelé
- module désactivé (toggle false) + `logChannelId` set → `client.sendMessage` non appelé
- `client.sendMessage` lève `DiscordAPIError: Unknown Channel` → loggé via logger, pas d'exception remontée

### 4. Hook A → B (apps/bot/src/modules/sanctions/createSanction.test.ts) — 1 test

Avec un `redis` mocké (méthode `publish` espionnée) :

- `createSanction(input)` appelle `db.sanction.create` puis `redis.publish('cookiebot:sanctions:created', JSON.stringify({shardIndex, sanction}))` avec le bon payload

**Total** : 22 nouveaux tests. Couverture : validation config, format
d'embed (9 variantes), gating de l'envoi (4 chemins), contrat publisher (1
contrat inter-modules).

## Fichiers créés

```
packages/shared/src/modLogs.ts
packages/shared/src/modLogs.test.ts
packages/shared/src/index.ts                       (modifié : re-export)
apps/bot/src/modules/mod-logs/index.ts
apps/bot/src/modules/mod-logs/embeds.ts
apps/bot/src/modules/mod-logs/embeds.test.ts
apps/bot/src/modules/mod-logs/listener.ts
apps/bot/src/modules/mod-logs/listener.test.ts
apps/bot/src/modules/mod-logs/events.ts
apps/bot/src/modules/sanctions/index.ts            (modifié : ajout du publish)
apps/bot/src/modules/sanctions/createSanction.test.ts (nouveau)
```

## Fichiers modifiés hors module

- `apps/bot/src/modules/sanctions/index.ts` (ou `service.ts` si séparable) :
  ajout d'un appel `ctx.redis.publish('cookiebot:sanctions:created', ...)` après
  chaque `db.sanction.create()` réussi.
- `packages/shared/src/index.ts` : re-export de `modLogsConfigSchema`,
  `ModLogsConfig`, `modLogsDefaultConfig`.

## Hors-scope explicite

- Pas de migration SQL (rien ne change en base).
- Pas de panel d'admin dans le dashboard pour modifier `logChannelId` (le bot
  n'a pas encore de panel ; ça viendra avec le sous-projet dashboard).
- Pas de filtrage par salon (tout est loggué partout).
- Pas de log d'erreurs du bot lui-même (canal de logs centralisé, distinct).
- Pas de log des mod-commands (slash `/mute`, etc.) : l'event de création de
  sanction suffit, le modo a déjà un retour visuel dans Discord.
- Pas d'agrégation, pas de statistiques, pas de recherche dans les logs (futur
  sous-projet audit).
