# Sous-projet A — Sanctions — Design

**Date** : 2026-07-09
**Sous-projet** : 2/11 (A) — Modération — Sanctions (data layer)
**Précédent** : 1/11 Socle (validé)
**Statut** : validé

## Contexte

Le chantier « Modération » de `CLAUDE.md` (point 2 de l'ordre de priorité) couvre
plusieurs choses distinctes : sanctions, automod, anti-raid, logs. Trop pour un
seul spec. Le chantier est découpé en quatre sous-projets livrés en séquence :

- **A — Sanctions (ce document)** : table + dépôt, pas de module, pas de commande.
- **B — Logs** : module `mod-logs` qui consomme les events Discord et les sanctions
  créées par A, et écrit des embeds dans un salon de logs.
- **C — Automod** : module `automod` qui détecte spam/scam/ghost-ping/mass-mention
  sur `messageCreate` et appelle A pour appliquer une sanction graduée.
- **D — Anti-raid** : module `anti-raid` qui détecte les join-flood et les comptes
  récents sur `guildMemberAdd`, et expose une commande `/lockdown`.

A est upstream de tout le reste : B/C/D écrivent des sanctions, donc le schéma et
le dépôt doivent être stables avant eux.

## Objectif

Livrer la **couche d'accès aux sanctions** : une table `sanction` et un dépôt
typé `SanctionRepo` dans `packages/db`. Aucune commande, aucun module, aucun
handler d'event.

**Critère de succès** : la migration `0002_sanctions.sql` appliquée sur Supabase
crée la table ; `SanctionRepo` est importable et testé contre un faux `Db` ; les
sous-projets B/C/D peuvent l'utiliser sans nouvelle migration dans `packages/db`.

**Hors périmètre** : aucune commande slash, aucune UI, pas d'expiration
automatique des mutes (lecture à la volée), pas de cron, pas de purge
automatique, pas d'audit log Discord (c'est le sous-projet B), pas de mute
role, pas de ban — uniquement la donnée.

## Décisions d'architecture

### 1. Schéma plat, un seul type de sanction

Tous les types partagent une seule table `sanction`, avec un enum `type` SQL et
les colonnes spécifiques au type en nullable. Quatre types : `warn`, `mute`,
`kick`, `ban`. C'est A1 dans la brainstorm : pas de polymorphisme.

**Pourquoi pas A2 (parent + tables filles)** : il y a 4 types fixes, pas un
graphe extensible. Le polymorphisme coûte plus en SQL brut qu'avec un ORM, et
nous utilisons `postgres.js` en tagged templates.

**Pourquoi pas A3 (jsonb polymorphic)** : la flexibilité n'a pas de valeur ici
— le `type` est un enum fermé, pas une configuration libre. Le pattern `jsonb`
est réservé à `guild_config` (configs de modules, changeantes par nature).

### 2. « Actif » est calculé à la lecture

Un mute est actif si `expires_at IS NULL OR expires_at > now()`. Le calcul se
fait dans la requête (`where expires_at is null or expires_at > now()`). Aucun
cron ne bascule un booléen. Aucun invariant temporel à maintenir dans la base.

**Trade-off accepté** : on ne sait pas, en lisant la base, distinguer un mute
« expiré » d'un mute « levé par un mod ». La distinction n'est pas nécessaire
au critère de succès, et un mute levé n'a aucune raison de rester en base
comme actif — c'est un événement, pas un état.

### 3. `moderator_id` = l'auteur de la sanction, y compris le bot

Toute sanction a un `moderator_id` non-null. Les sanctions automatiques
posées par l'automod utilisent `client.user.id` (l'ID du bot). Distinguer
« manuel » vs « auto » est une jointure `guild.id = <bot_id>`, pas une colonne
dédiée.

**Pourquoi pas de colonne `source`** : le contexte de la sanction (le message
qui l'a causée, le détecteur qui s'est déclenché) n'est pas nécessaire pour le
sous-projet A. Si B ou C en ont besoin, ils l'ajoutent à ce moment-là — pas
maintenant.

### 4. Pas de rétention automatique

Toutes les sanctions sont conservées indéfiniment. Pas de cron de purge, pas de
partitionnement par date. La ligne est la vérité ; un admin peut supprimer à la
main depuis la console Supabase si besoin. Une politique de rétention est une
décision produit qui n'est pas figée ; l'ajouter plus tard ne casserait rien.

### 5. Mute permanent refusé par la validation

Un mute sans expiration n'est pas une sanction licite dans ce projet : un mute
doit être temporaire (1 seconde à 1 an). C'est une décision produit : `mute =
temporaire`, `ban = permanent`. La validation zod rejette `durationSeconds`
manquant, ≤ 0, ou > 31 536 000. Côté SQL, `type = 'mute'` impose
`duration_seconds is not null` (check constraint).

**Pourquoi** : un mute permanent est une punition excessive, presque un ban
déguisé. Si on veut bannir, on utilise `ban`. Cette séparation conceptuelle
facilite l'audit et la communication aux membres (« ton mute a expiré » vs
« tu es banni »).

### 6. Le dépôt est fin, la validation est à la frontière

`SanctionRepo` ne valide pas ses entrées : c'est une couche fine sur SQL. La
validation zod vit dans `packages/shared/src/sanction.ts` et est appliquée par
l'appelant. Un test peut appeler `create` avec n'importe quoi ; un module
applicatif doit passer par le schéma zod d'abord.

## Modèle de données

```sql
create table sanction (
  id                  text primary key,                -- snowflake / nanoid
  guild_id            text not null references guild(id) on delete cascade,
  user_id             text not null,                   -- snowflake Discord
  moderator_id        text not null,                   -- snowflake Discord (humain ou bot)
  type                text not null check (type in ('warn', 'mute', 'kick', 'ban')),
  reason              text not null,
  duration_seconds    integer,                         -- null sauf pour mute
  delete_message_days integer check (delete_message_days between 0 and 7),  -- null sauf pour ban
  created_at          timestamptz not null default now(),
  expires_at          timestamptz,                     -- non-null pour mute, null pour les autres
  -- Contraintes différentielles par type (doublent la validation applicative) :
  constraint sanction_mute_has_duration
    check (type <> 'mute' or duration_seconds is not null),
  constraint sanction_mute_has_expiry
    check (type <> 'mute' or expires_at is not null),
  constraint sanction_not_mute_no_extras
    check (type = 'mute' or (duration_seconds is null and expires_at is null))
);

-- Audit par utilisateur : quelles sanctions pour ce user ?
create index sanction_guild_user_idx
  on sanction (guild_id, user_id, created_at desc);

-- Listing chronologique du serveur : toutes les sanctions récentes
create index sanction_guild_recent_idx
  on sanction (guild_id, created_at desc);

-- Détection de récidive : ce user a-t-il un mute actif ? Requête chaude
-- de l'automod, exécutée sur chaque messageCreate.
create index sanction_active_mute_idx
  on sanction (guild_id, user_id) where type = 'mute' and expires_at is not null;
```

`★ Remarque` : `id` est du `text` (snowflake Discord ou nanoid généré par
l'app), pas du `bigserial` — les snowflakes sont des `string` dans tout le
projet, et c'est la cohérence avec `guild.id`.

## Contrat `SanctionRepo`

`packages/shared/src/db.ts` ajoute aux côtés des 3 dépôts existants :

```ts
export type SanctionType = 'warn' | 'mute' | 'kick' | 'ban';

export interface Sanction {
  id: string;
  guildId: string;
  userId: string;
  moderatorId: string;
  type: SanctionType;
  reason: string;
  durationSeconds: number | null;
  deleteMessageDays: number | null;
  createdAt: Date;
  expiresAt: Date | null;
}

export interface CreateSanctionInput {
  id: string;
  guildId: string;
  userId: string;
  moderatorId: string;
  type: SanctionType;
  reason: string;
  durationSeconds?: number | null;
  deleteMessageDays?: number | null;
  expiresAt?: Date | null;
}

export interface SanctionRepo {
  create(input: CreateSanctionInput): Promise<Sanction>;
  listByUser(guildId: string, userId: string, limit?: number): Promise<Sanction[]>;
  findActiveMute(guildId: string, userId: string): Promise<Sanction | null>;
  listByGuild(guildId: string, opts?: { since?: Date; limit?: number }): Promise<Sanction[]>;
}
```

`Db` (déjà dans `shared/src/db.ts`) est étendu : `db: { ...; sanction: SanctionRepo }`.

**Pourquoi `CreateSanctionInput` ≠ `Sanction`** : la première a des champs
optional (l'appelant omet `durationSeconds` pour un `warn`), la seconde est
toujours complète (la base a des valeurs ou `null` explicites). Pattern
standard DTO applicatif vs entité persistée.

**Pourquoi pas d'idempotence** : poser deux warns identiques n'est pas une
erreur — c'est la récidive. Si un consommateur veut éviter les doublons, il
appelle `listByUser` en amont. Le dépôt ne fait pas d'upsert ; ça n'a pas de
sens.

**`findActiveMute` est la requête chaude** : un seul `SELECT`, l'index partiel
`sanction_active_mute_idx` la couvre. C'est l'appel que l'automod fera sur
chaque `messageCreate`.

## Validation zod

`packages/shared/src/sanction.ts` (nouveau fichier) :

```ts
import { z } from 'zod';

export const sanctionTypeSchema = z.enum(['warn', 'mute', 'kick', 'ban']);

export const createSanctionSchema = z.discriminatedUnion('type', [
  z.object({
    id: z.string().min(1),
    guildId: z.string().min(1),
    userId: z.string().min(1),
    moderatorId: z.string().min(1),
    type: z.literal('warn'),
    reason: z.string().min(1).max(500),
  }),
  z.object({
    id: z.string().min(1),
    guildId: z.string().min(1),
    userId: z.string().min(1),
    moderatorId: z.string().min(1),
    type: z.literal('mute'),
    reason: z.string().min(1).max(500),
    durationSeconds: z.number().int().min(1).max(31_536_000), // 1s à 1 an
    expiresAt: z.date(),
  }),
  z.object({
    id: z.string().min(1),
    guildId: z.string().min(1),
    userId: z.string().min(1),
    moderatorId: z.string().min(1),
    type: z.literal('kick'),
    reason: z.string().min(1).max(500),
  }),
  z.object({
    id: z.string().min(1),
    guildId: z.string().min(1),
    userId: z.string().min(1),
    moderatorId: z.string().min(1),
    type: z.literal('ban'),
    reason: z.string().min(1).max(500),
    deleteMessageDays: z.number().int().min(0).max(7).optional(),
  }),
]);

export type CreateSanction = z.infer<typeof createSanctionSchema>;
```

`z.discriminatedUnion` rend obligatoire la présence des champs spécifiques au
type _par construction_ : un `mute` sans `durationSeconds` ne compile pas en
TypeScript, et la validation runtime rejette la même forme avec un message
d'erreur explicite.

`expiresAt` est calculé en amont (côté consommateur) à partir de
`durationSeconds + now()`. Le dépôt reçoit la date déjà résolue.

`★ Remarque` : le `reason` est borné à 500 caractères. Discord impose 512
caractères max pour une raison de ban dans l'API ; 500 laisse une marge pour
éventuellement préfixer avec `[auto]`.

## Implémentation du dépôt

`packages/db/src/repositories/sanction.ts` (nouveau fichier) — points clés :

- Toutes les requêtes sont des tagged templates `postgres.js`, **zéro
  concaténation**, comme les trois dépôts existants.
- Un seul `mapRow` privé factorise la conversion `snake_case → camelCase` :
  `guild_id → guildId`, `duration_seconds → durationSeconds`, etc.
- `create` retourne la ligne insérée (`returning *`) pour que l'appelant ait
  `id` et `createdAt` sans SELECT supplémentaire.
- `findActiveMute` est un `select ... where type = 'mute' and (expires_at is
null or expires_at > now())` — la version avec `null` ne devrait jamais
  matcher en pratique (la validation zod interdit le mute permanent), mais la
  garde technique reste pour le cas où quelqu'un appelle le dépôt
  directement avec un input bypassant la validation.
- `listByUser` accepte un `limit` (défaut 50). Borne non-optionnelle côté code.
- `listByGuild` accepte `{ since?, limit? }`. `since` filtre `created_at >=
since`. `limit` par défaut 100.

## Tests

`packages/db/src/repositories/sanction.test.ts` (nouveau fichier).

10 tests, contre un faux `Db` (pattern identique à `client.test.ts`) :

| #   | Test                                                                                   | Vérifie                                |
| --- | -------------------------------------------------------------------------------------- | -------------------------------------- |
| 1   | `create` insère un `warn` et retourne la ligne avec `createdAt`                        | mapping colonnes, retour `returning *` |
| 2   | `create` insère un `mute` avec `durationSeconds` et `expiresAt`                        | champs spécifiques au mute persistés   |
| 3   | `create` insère un `ban` avec `deleteMessageDays`                                      | champ spécifique au ban                |
| 4   | `listByUser` retourne les sanctions triées desc par `createdAt` et applique le `limit` | tri + borne                            |
| 5   | `listByUser` avec `limit` par défaut de 50                                             | borne par défaut                       |
| 6   | `findActiveMute` retourne la sanction si `expiresAt` est dans le futur                 | cas actif                              |
| 7   | `findActiveMute` retourne `null` si `expiresAt` est dans le passé                      | cas expiré                             |
| 8   | `findActiveMute` ignore les sanctions d'autres types (warn/ban)                        | pas de faux positif                    |
| 9   | `listByGuild` filtre par `since` et applique `limit`                                   | audit temporel                         |
| 10  | `listByGuild` sans `since` renvoie tout (jusqu'à `limit`)                              | comportement par défaut                |

`packages/shared/src/sanction.test.ts` (nouveau fichier) — tests de la
validation zod :

| #   | Test                                                                                          | Vérifie                          |
| --- | --------------------------------------------------------------------------------------------- | -------------------------------- |
| 1   | `createSanctionSchema` accepte un `warn` valide                                               | cas nominal                      |
| 2   | `createSanctionSchema` accepte un `mute` avec `durationSeconds` dans la borne [1, 31_536_000] | mute valide                      |
| 3   | `createSanctionSchema` rejette un `mute` sans `durationSeconds`                               | discrimination par type          |
| 4   | `createSanctionSchema` rejette un `mute` avec `durationSeconds = 0`                           | borne basse                      |
| 5   | `createSanctionSchema` rejette un `mute` avec `durationSeconds > 31_536_000`                  | borne haute (1 an)               |
| 6   | `createSanctionSchema` accepte un `kick` sans extras                                          | kick minimal                     |
| 7   | `createSanctionSchema` accepte un `ban` avec `deleteMessageDays = 0` (cas légitime)           | ban minimal                      |
| 8   | `createSanctionSchema` rejette un `ban` avec `deleteMessageDays = 8`                          | borne haute (7j max API Discord) |
| 9   | `createSanctionSchema` rejette un `reason` vide                                               | raison obligatoire               |
| 10  | `createSanctionSchema` rejette un `reason` de 501 caractères                                  | borne haute                      |

**Les requêtes SQL elles-mêmes ne sont pas testées ici.** La couche
`packages/db` n'a pas de tests d'intégration (cf. spec du socle §Tests).
C'est le rôle de la vérification E2E : appliquer la migration sur Supabase,
insérer une ligne via la console, vérifier que le dépôt la lit.

## Séquence d'implémentation

1. Créer la migration `0002_sanctions.sql`.
2. Étendre `Db` et `SanctionRepo` dans `packages/shared/src/db.ts`.
3. Créer `packages/shared/src/sanction.ts` avec le schéma zod.
4. Étendre `packages/shared/src/index.ts` pour re-exporter le schéma.
5. Implémenter `packages/db/src/repositories/sanction.ts`.
6. Étendre `packages/db/src/index.ts` pour câbler `createSanctionRepo`.
7. Tests `packages/shared/src/sanction.test.ts`.
8. Tests `packages/db/src/repositories/sanction.test.ts`.
9. Vérifier `pnpm test` (75 tests attendus : 55 actuels + 10 shared + 10 db) et `pnpm typecheck` propre.

## Hors périmètre (rappel)

Pas de commande slash, pas d'UI, pas d'expiration automatique, pas de cron,
pas d'audit log Discord, pas de mute role, pas de ban — uniquement la donnée
et la couche d'accès. Les sous-projets B (logs), C (automod), D (anti-raid)
consomment ce dépôt sans modification de schéma.

## Sous-projet suivant

B — Logs : module `mod-logs` qui consomme les events Discord
(`messageDelete`, `messageUpdate`, `guildMemberAdd`, `guildMemberRemove`,
`guildMemberUpdate`) et écrit des embeds dans un salon de logs configuré par
`guild_config`. Aussi : à chaque création de sanction par A, poster un embed
dans le salon de logs. La dépendance inverse (B lit A) est linéaire : pas de
boucle, pas de cycle.
