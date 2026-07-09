# Sanctions — Data Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `sanction` table and a typed `SanctionRepo` so that future moderation sub-projects (logs, automod, anti-raid) can read and write sanctions without re-designing the schema.

**Architecture:** Single flat SQL table `sanction` with an enum `type` and type-specific nullable columns. Zod-validated DTO at the application boundary (`packages/shared/src/sanction.ts`). Thin SQL repo (`packages/db/src/repositories/sanction.ts`) that maps `snake_case` columns to `camelCase` and uses postgres.js tagged templates. No module, no commands, no expiry cron, no application logic — pure data layer.

**Tech Stack:** TypeScript strict ESM, `postgres.js` (with `prepare: false`), `zod` 3.25, `vitest` 2.1.

## Global Constraints

- SQL: tagged templates only, no string concatenation (CLAUDE.md §7).
- Snowflake IDs: `text`, not `bigserial` (CLAUDE.md §6).
- Snake_case in SQL, camelCase in TypeScript: factor a single `mapRow` per repo.
- Migrations: immutable, manually applied to Supabase, zero-padded numbering.
- Tests: pure unit tests against a fake `Sql`. No real DB connection in unit tests.
- No empty `catch`. Errors propagate to the caller.
- Conventional commits with `!` for breaking changes.

---

## Task 1: Migration `0002_sanctions.sql`

**Files:**
- Create: `packages/db/migrations/0002_sanctions.sql`

- [ ] **Step 1: Create the migration file with the full schema**

Write `packages/db/migrations/0002_sanctions.sql` with exactly this content:

```sql
-- Sanctions : table unique pour warn / mute / kick / ban.
--
-- Pourquoi plat (pas de polymorphisme) : 4 types fixes, pas un graphe
-- extensible. Le polymorphisme coûte plus en SQL brut qu'avec un ORM,
-- et nous utilisons postgres.js en tagged templates.
--
-- Pourquoi 'actif' calculé à la lecture : aucun cron ne bascule un
-- booléen, aucun invariant temporel à maintenir. findActiveMute filtre
-- `expires_at is null or expires_at > now()` au moment de la requête.
--
-- Pourquoi moderator_id pour tous (y compris le bot) : distinguer
-- 'manuel' vs 'auto' est une jointure guild.id = <bot_id>, pas une
-- colonne dédiée.
--
-- Conventions (cf. 0001_init.sql) :
--   - snake_case noms de tables / colonnes
--   - snowflake Discord en text
--   - on delete cascade : retirer le bot d'un serveur nettoie ses sanctions

create table sanction (
  id                  text primary key,                -- snowflake Discord ou nanoid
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
-- de l'automod, exécutée sur chaque messageCreate. Index partiel : ne
-- contient que les lignes mute non expirées, reste petit.
create index sanction_active_mute_idx
  on sanction (guild_id, user_id) where type = 'mute' and expires_at is not null;
```

- [ ] **Step 2: Verify the file looks right**

Run: `cat packages/db/migrations/0002_sanctions.sql`
Expected: the file content from Step 1, ending with the `create index sanction_active_mute_idx ...` statement.

- [ ] **Step 3: Commit**

```bash
git add packages/db/migrations/0002_sanctions.sql
git commit -m "feat(db): ajoute la migration 0002_sanctions"
```

---

## Task 2: Extend `Db` interface with `SanctionRepo` in `packages/shared/src/db.ts`

**Files:**
- Modify: `packages/shared/src/db.ts:12-30`

- [ ] **Step 1: Add the new types and repo interface**

Replace the entire content of `packages/shared/src/db.ts` with:

```ts
/**
 * Surface publique de la couche d'accès aux données.
 *
 * Ce type est défini dans `shared` (et non dans `db`) pour briser le cycle :
 * `db` dépend de `shared` (pour `Module`), `shared` doit donc pouvoir
 * décrire la forme d'un `Db` sans l'importer.
 *
 * Un module reçoit un `db: Db` par son `ModuleContext`. Il ne peut PAS
 * ouvrir sa propre connexion ni écrire de SQL : les méthodes exposées sont
 * les seules fenêtres sur la base.
 */
export interface GuildConfigRepo {
  find(guildId: string, moduleName: string): Promise<unknown | null>;
  upsert(guildId: string, moduleName: string, config: unknown): Promise<void>;
}

export interface ModuleStateRepo {
  listEnabled(guildId: string): Promise<string[]>;
  upsert(guildId: string, moduleName: string, enabled: boolean): Promise<void>;
}

export interface GuildRepo {
  upsert(id: string, name: string): Promise<void>;
}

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

export interface Db {
  guild: GuildRepo;
  guildConfig: GuildConfigRepo;
  moduleState: ModuleStateRepo;
  sanction: SanctionRepo;
}
```

- [ ] **Step 2: Verify typecheck passes**

Run: `cd packages/shared && pnpm typecheck`
Expected: exit 0, no output.

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/db.ts
git commit -m "feat(shared): ajoute SanctionRepo à l'interface Db"
```

---

## Task 3: Create zod schema `packages/shared/src/sanction.ts`

**Files:**
- Create: `packages/shared/src/sanction.ts`

- [ ] **Step 1: Create the schema file**

Write `packages/shared/src/sanction.ts` with exactly this content:

```ts
import { z } from 'zod';

/**
 * Schéma zod pour la création d'une sanction.
 *
 * Le dépôt (`SanctionRepo.create`) ne valide PAS : c'est une couche
 * fine sur SQL. La validation vit ici et est appliquée par l'appelant
 * (commande, détecteur automod, etc.). Un test peut appeler `create`
 * avec n'importe quoi ; un module applicatif doit passer par ce schéma
 * d'abord.
 *
 * `z.discriminatedUnion` rend obligatoire la présence des champs
 * spécifiques au type *par construction* : un `mute` sans
 * `durationSeconds` ne compile pas en TypeScript, et la validation
 * runtime rejette la même forme avec un message explicite.
 *
 * Bornes :
 *   - durationSeconds : 1 à 31 536 000 (1s à 1 an). Mute permanent
 *     interdit : un mute sans expiration n'est pas une sanction licite
 *     dans ce projet (mute = temporaire, ban = permanent).
 *   - reason : 1 à 500 caractères. Discord impose 512 max pour une
 *     raison de ban ; 500 laisse une marge pour un préfixe éventuel
 *     (ex. `[auto]`).
 *   - deleteMessageDays : 0 à 7. Plafond imposé par l'API Discord.
 */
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
    durationSeconds: z.number().int().min(1).max(31_536_000),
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

- [ ] **Step 2: Verify typecheck passes**

Run: `cd packages/shared && pnpm typecheck`
Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/sanction.ts
git commit -m "feat(shared): ajoute le schéma zod pour CreateSanction"
```

---

## Task 4: Re-export `sanction.ts` from `packages/shared/src/index.ts`

**Files:**
- Modify: `packages/shared/src/index.ts:1-8`

- [ ] **Step 1: Add the re-export**

Replace the content of `packages/shared/src/index.ts` with:

```ts
export { parseEnv, type Env } from './env.js';
export * from './db.js';
export * from './types.js';
export * from './sanction.js';

import { parseEnv } from './env.js';

export const env = parseEnv(process.env);
```

- [ ] **Step 2: Verify typecheck passes**

Run: `cd packages/shared && pnpm typecheck`
Expected: exit 0.

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/index.ts
git commit -m "feat(shared): re-exporte le schéma sanction"
```

---

## Task 5: Write zod schema tests `packages/shared/src/sanction.test.ts`

**Files:**
- Create: `packages/shared/src/sanction.test.ts`

- [ ] **Step 1: Create the test file with 10 failing tests**

Write `packages/shared/src/sanction.test.ts` with exactly this content:

```ts
import { describe, expect, it } from 'vitest';
import { createSanctionSchema } from './sanction.js';

describe('createSanctionSchema', () => {
  it('accepte un warn valide', () => {
    const result = createSanctionSchema.parse({
      id: 'sanction-1',
      guildId: 'guild-1',
      userId: 'user-1',
      moderatorId: 'mod-1',
      type: 'warn',
      reason: 'spam',
    });
    expect(result.type).toBe('warn');
  });

  it('accepte un mute avec durationSeconds dans [1, 31536000]', () => {
    const result = createSanctionSchema.parse({
      id: 'sanction-1',
      guildId: 'guild-1',
      userId: 'user-1',
      moderatorId: 'mod-1',
      type: 'mute',
      reason: 'flood',
      durationSeconds: 3600,
      expiresAt: new Date('2026-07-09T12:00:00Z'),
    });
    expect(result.type).toBe('mute');
    if (result.type === 'mute') {
      expect(result.durationSeconds).toBe(3600);
    }
  });

  it('rejette un mute sans durationSeconds', () => {
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'mute',
        reason: 'flood',
        expiresAt: new Date('2026-07-09T12:00:00Z'),
      }),
    ).toThrow();
  });

  it('rejette un mute avec durationSeconds = 0', () => {
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'mute',
        reason: 'flood',
        durationSeconds: 0,
        expiresAt: new Date('2026-07-09T12:00:00Z'),
      }),
    ).toThrow();
  });

  it('rejette un mute avec durationSeconds > 31536000', () => {
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'mute',
        reason: 'flood',
        durationSeconds: 31_536_001,
        expiresAt: new Date('2027-07-10T12:00:00Z'),
      }),
    ).toThrow();
  });

  it('accepte un kick sans extras', () => {
    const result = createSanctionSchema.parse({
      id: 'sanction-1',
      guildId: 'guild-1',
      userId: 'user-1',
      moderatorId: 'mod-1',
      type: 'kick',
      reason: 'trouble',
    });
    expect(result.type).toBe('kick');
  });

  it('accepte un ban avec deleteMessageDays = 0 (cas légitime)', () => {
    const result = createSanctionSchema.parse({
      id: 'sanction-1',
      guildId: 'guild-1',
      userId: 'user-1',
      moderatorId: 'mod-1',
      type: 'ban',
      reason: 'scam',
      deleteMessageDays: 0,
    });
    expect(result.type).toBe('ban');
    if (result.type === 'ban') {
      expect(result.deleteMessageDays).toBe(0);
    }
  });

  it('rejette un ban avec deleteMessageDays = 8', () => {
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'ban',
        reason: 'scam',
        deleteMessageDays: 8,
      }),
    ).toThrow();
  });

  it('rejette un reason vide', () => {
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'warn',
        reason: '',
      }),
    ).toThrow();
  });

  it('rejette un reason de 501 caractères', () => {
    const longReason = 'a'.repeat(501);
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'warn',
        reason: longReason,
      }),
    ).toThrow();
  });
});
```

- [ ] **Step 2: Run the tests — they should all pass (schema is already implemented in Task 3)**

Run: `cd packages/shared && pnpm test`
Expected: 10 new tests in `sanction.test.ts` all pass. Total 16 (6 env + 10 sanction).

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/sanction.test.ts
git commit -m "test(shared): couvre la validation zod de CreateSanction"
```

---

## Task 6: Implement `createSanctionRepo` in `packages/db/src/repositories/sanction.ts`

**Files:**
- Create: `packages/db/src/repositories/sanction.ts`

- [ ] **Step 1: Create the repo file**

Write `packages/db/src/repositories/sanction.ts` with exactly this content:

```ts
import type { Sql } from 'postgres';
import type { Sanction, SanctionRepo, CreateSanctionInput } from '@cookiebot/shared';

/**
 * Convertit une ligne SQL (snake_case) en entité Sanction (camelCase).
 * La base utilise `created_at`, `expires_at`, etc. — le reste du code
 * manipule des `Date` et des `number` ou `null` typés.
 */
function mapRow(row: SanctionRow): Sanction {
  return {
    id: row.id,
    guildId: row.guild_id,
    userId: row.user_id,
    moderatorId: row.moderator_id,
    type: row.type,
    reason: row.reason,
    durationSeconds: row.duration_seconds,
    deleteMessageDays: row.delete_message_days,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

interface SanctionRow {
  id: string;
  guild_id: string;
  user_id: string;
  moderator_id: string;
  type: 'warn' | 'mute' | 'kick' | 'ban';
  reason: string;
  duration_seconds: number | null;
  delete_message_days: number | null;
  created_at: Date;
  expires_at: Date | null;
}

export function createSanctionRepo(sql: Sql): { sanction: SanctionRepo } {
  return {
    sanction: {
      async create(input: CreateSanctionInput): Promise<Sanction> {
        const rows = await sql<SanctionRow[]>`
          insert into sanction (
            id, guild_id, user_id, moderator_id, type, reason,
            duration_seconds, delete_message_days, expires_at
          )
          values (
            ${input.id},
            ${input.guildId},
            ${input.userId},
            ${input.moderatorId},
            ${input.type},
            ${input.reason},
            ${input.durationSeconds ?? null},
            ${input.deleteMessageDays ?? null},
            ${input.expiresAt ?? null}
          )
          returning *
        `;
        const row = rows[0];
        if (!row) {
          throw new Error('create : aucune ligne retournée par RETURNING');
        }
        return mapRow(row);
      },

      async listByUser(guildId: string, userId: string, limit = 50): Promise<Sanction[]> {
        const rows = await sql<SanctionRow[]>`
          select *
          from sanction
          where guild_id = ${guildId} and user_id = ${userId}
          order by created_at desc
          limit ${limit}
        `;
        return rows.map(mapRow);
      },

      async findActiveMute(guildId: string, userId: string): Promise<Sanction | null> {
        const rows = await sql<SanctionRow[]>`
          select *
          from sanction
          where guild_id = ${guildId}
            and user_id = ${userId}
            and type = 'mute'
            and (expires_at is null or expires_at > now())
          order by created_at desc
          limit 1
        `;
        const row = rows[0];
        return row ? mapRow(row) : null;
      },

      async listByGuild(
        guildId: string,
        opts: { since?: Date; limit?: number } = {},
      ): Promise<Sanction[]> {
        const limit = opts.limit ?? 100;
        const rows = opts.since
          ? await sql<SanctionRow[]>`
              select *
              from sanction
              where guild_id = ${guildId} and created_at >= ${opts.since}
              order by created_at desc
              limit ${limit}
            `
          : await sql<SanctionRow[]>`
              select *
              from sanction
              where guild_id = ${guildId}
              order by created_at desc
              limit ${limit}
            `;
        return rows.map(mapRow);
      },
    },
  };
}
```

- [ ] **Step 2: Verify typecheck passes**

Run: `cd packages/db && pnpm typecheck`
Expected: exit 0. (`db` package doesn't import the new code yet — it just needs the types from `shared` to resolve. Since `sanction.ts` is not yet imported, typecheck might be silent on it. That's fine; Task 7 wires it in.)

- [ ] **Step 3: Commit**

```bash
git add packages/db/src/repositories/sanction.ts
git commit -m "feat(db): ajoute le dépôt SanctionRepo"
```

---

## Task 7: Wire `createSanctionRepo` into `createDb` in `packages/db/src/client.ts`

**Files:**
- Modify: `packages/db/src/client.ts:3-5, 42-46`

- [ ] **Step 1: Add the import**

In `packages/db/src/client.ts`, replace the import block (lines 1-5):

```ts
import postgres from 'postgres';
import type { Db } from '@cookiebot/shared';
import { createGuildRepo } from './repositories/guild.js';
import { createGuildConfigRepo } from './repositories/guildConfig.js';
import { createModuleStateRepo } from './repositories/moduleState.js';
import { createSanctionRepo } from './repositories/sanction.js';
```

- [ ] **Step 2: Spread `createSanctionRepo` into the returned object**

In the same file, replace the return object (lines 42-47):

```ts
  return {
    ...createGuildRepo(sql),
    ...createGuildConfigRepo(sql),
    ...createModuleStateRepo(sql),
    ...createSanctionRepo(sql),
    $close: () => sql.end({ timeout: 5 }),
  };
```

- [ ] **Step 3: Verify typecheck passes**

Run: `cd packages/db && pnpm typecheck`
Expected: exit 0.

- [ ] **Step 4: Verify existing tests still pass**

Run: `cd packages/db && pnpm test`
Expected: `client.test.ts` 2 tests still pass. (No `sanction` test exists yet — Task 8.)

- [ ] **Step 5: Commit**

```bash
git add packages/db/src/client.ts
git commit -m "feat(db): câble SanctionRepo dans createDb"
```

---

## Task 8: Write repo tests `packages/db/src/repositories/sanction.test.ts`

**Files:**
- Create: `packages/db/src/repositories/sanction.test.ts`

- [ ] **Step 1: Create a vitest config for the `db` package that loads test env vars**

The shared package has a `vitest.config.ts` that pre-sets `DATABASE_URL` and other env vars from `parseEnv`. The `db` package doesn't have one — vitest uses its built-in defaults, which work for the existing `client.test.ts` (which only checks function existence, never actually runs SQL). For our repo tests we need a fake `Sql`, so env vars aren't actually consumed — but consistency demands we add a config so future tests don't drift.

Create `packages/db/vitest.config.ts` with exactly this content:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    env: {
      DISCORD_TOKEN: 'test-token',
      DISCORD_CLIENT_ID: '000000000000000000',
      DATABASE_URL: 'postgresql://u:p@pooler.supabase.com:6543/postgres',
      REDIS_URL: 'rediss://default:p@host.upstash.io:6379',
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
    },
  },
});
```

- [ ] **Step 2: Create the test file with a fake `Sql`**

Write `packages/db/src/repositories/sanction.test.ts` with exactly this content:

```ts
import { describe, expect, it, beforeEach } from 'vitest';
import type { Sql } from 'postgres';
import { createSanctionRepo } from './sanction.js';
import type {
  Sanction,
  CreateSanctionInput,
  SanctionType,
} from '@cookiebot/shared';

/**
 * `postgres.js` expose `sql` comme un *tagged template function* qui
 * retourne aussi une Promise (`then`). On a besoin d'un fake qui :
 *   1. agit comme un template tag (reçoit `strings` et `values`)
 *   2. expose un `.then` pour que `await` fonctionne
 *   3. enregistre l'appel pour qu'on puisse l'inspecter dans les tests
 *   4. retourne des lignes pré-câblées
 *
 * `sql` est typé comme une *union* de surcharges par `unsafe`-tag. On
 * caste en `any` à l'intérieur de `query` parce qu'on n'utilise pas
 * les surcharges individuellement, on stubbe la fonction entière.
 */
type Row = {
  id: string;
  guild_id: string;
  user_id: string;
  moderator_id: string;
  type: SanctionType;
  reason: string;
  duration_seconds: number | null;
  delete_message_days: number | null;
  created_at: Date;
  expires_at: Date | null;
};

interface RecordedQuery {
  sql: string;
  values: unknown[];
}

function createFakeSql(cannedRows: Row[] = []): { sql: Sql; queries: RecordedQuery[] } {
  const queries: RecordedQuery[] = [];

  // Le `as unknown as Sql` est nécessaire : on ne peut pas typer
  // finement un fake pour `postgres.js` qui est une union de surcharges.
  // Le repo n'utilise que la surface `sql<...>``strings`...
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const sqlText = strings.join('?');
    queries.push({ sql: sqlText, values });
    return Promise.resolve(cannedRows);
  }) as unknown as Sql;

  return { sql, queries };
}

const baseInput: CreateSanctionInput = {
  id: 'sanction-1',
  guildId: 'guild-1',
  userId: 'user-1',
  moderatorId: 'mod-1',
  type: 'warn',
  reason: 'spam',
};

function rowFromInput(input: CreateSanctionInput, overrides: Partial<Row> = {}): Row {
  return {
    id: input.id,
    guild_id: input.guildId,
    user_id: input.userId,
    moderator_id: input.moderatorId,
    type: input.type,
    reason: input.reason,
    duration_seconds: input.durationSeconds ?? null,
    delete_message_days: input.deleteMessageDays ?? null,
    created_at: new Date('2026-07-09T12:00:00Z'),
    expires_at: input.expiresAt ?? null,
    ...overrides,
  };
}

describe('createSanctionRepo', () => {
  let queries: RecordedQuery[];
  let repo: ReturnType<typeof createSanctionRepo>['sanction'];

  beforeEach(() => {
    queries = [];
  });

  describe('create', () => {
    it('insère un warn et retourne la ligne avec createdAt', async () => {
      const canned = [rowFromInput(baseInput)];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.create(baseInput);

      expect(result.id).toBe('sanction-1');
      expect(result.guildId).toBe('guild-1');
      expect(result.type).toBe('warn');
      expect(result.createdAt).toBeInstanceOf(Date);
      expect(queries).toHaveLength(1);
      expect(queries[0]?.sql).toContain('insert into sanction');
      expect(queries[0]?.sql).toContain('returning *');
    });

    it('insère un mute avec durationSeconds et expiresAt', async () => {
      const muteInput: CreateSanctionInput = {
        ...baseInput,
        type: 'mute',
        reason: 'flood',
        durationSeconds: 3600,
        expiresAt: new Date('2026-07-09T13:00:00Z'),
      };
      const canned = [rowFromInput(muteInput)];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.create(muteInput);

      expect(result.type).toBe('mute');
      expect(result.durationSeconds).toBe(3600);
      expect(result.expiresAt).toEqual(new Date('2026-07-09T13:00:00Z'));
      expect(queries[0]?.values).toContain(3600);
    });

    it('insère un ban avec deleteMessageDays', async () => {
      const banInput: CreateSanctionInput = {
        ...baseInput,
        type: 'ban',
        reason: 'scam',
        deleteMessageDays: 7,
      };
      const canned = [rowFromInput(banInput)];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.create(banInput);

      expect(result.type).toBe('ban');
      expect(result.deleteMessageDays).toBe(7);
      expect(queries[0]?.values).toContain(7);
    });
  });

  describe('listByUser', () => {
    it('retourne les sanctions triées desc par createdAt et applique le limit', async () => {
      const canned = [
        rowFromInput(baseInput, { id: 's1', created_at: new Date('2026-07-09T10:00:00Z') }),
        rowFromInput(baseInput, { id: 's2', created_at: new Date('2026-07-08T10:00:00Z') }),
      ];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.listByUser('guild-1', 'user-1', 10);

      expect(result).toHaveLength(2);
      expect(result[0]?.id).toBe('s1');
      expect(result[1]?.id).toBe('s2');
      expect(queries[0]?.sql).toContain('order by created_at desc');
      expect(queries[0]?.values).toContain(10);
    });

    it('utilise le limit par défaut de 50', async () => {
      const { sql, queries: q } = createFakeSql([]);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      await repo.listByUser('guild-1', 'user-1');

      expect(queries[0]?.values).toContain(50);
    });
  });

  describe('findActiveMute', () => {
    it('retourne la sanction si expiresAt est dans le futur', async () => {
      const futureMute = rowFromInput(
        { ...baseInput, type: 'mute', durationSeconds: 3600 },
        { expires_at: new Date('2027-01-01T00:00:00Z') },
      );
      const { sql, queries: q } = createFakeSql([futureMute]);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.findActiveMute('guild-1', 'user-1');

      expect(result).not.toBeNull();
      expect(result?.type).toBe('mute');
      expect(queries[0]?.sql).toContain("type = 'mute'");
      expect(queries[0]?.sql).toContain('expires_at > now()');
    });

    it('retourne null si expiresAt est dans le passé', async () => {
      const { sql, queries: q } = createFakeSql([]);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.findActiveMute('guild-1', 'user-1');

      expect(result).toBeNull();
    });

    it('ignore les sanctions d autres types (warn/ban)', async () => {
      const { sql, queries: q } = createFakeSql([]);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.findActiveMute('guild-1', 'user-1');

      expect(result).toBeNull();
      // Le filtre est dans la requête — le fake renvoie 0 ligne, mais
      // on vérifie que la clause WHERE exclut explicitement warn/ban.
      expect(queries[0]?.sql).toContain("type = 'mute'");
    });
  });

  describe('listByGuild', () => {
    it('filtre par since et applique limit', async () => {
      const since = new Date('2026-07-01T00:00:00Z');
      const canned = [rowFromInput(baseInput)];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.listByGuild('guild-1', { since, limit: 25 });

      expect(result).toHaveLength(1);
      expect(queries[0]?.sql).toContain('created_at >=');
      expect(queries[0]?.values).toContain(since);
      expect(queries[0]?.values).toContain(25);
    });

    it('sans since renvoie tout (jusqu a limit)', async () => {
      const canned = [rowFromInput(baseInput)];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.listByGuild('guild-1');

      expect(result).toHaveLength(1);
      expect(queries[0]?.sql).not.toContain('created_at >=');
      // limit par défaut = 100
      expect(queries[0]?.values).toContain(100);
    });
  });
});
```

- [ ] **Step 3: Run the tests**

Run: `cd packages/db && pnpm test`
Expected: 10 new tests in `sanction.test.ts` all pass. Total 12 (2 client + 10 sanction).

- [ ] **Step 4: Commit**

```bash
git add packages/db/vitest.config.ts packages/db/src/repositories/sanction.test.ts
git commit -m "test(db): couvre SanctionRepo avec un faux Sql"
```

---

## Task 9: Final verification

**Files:** (none — verification only)

- [ ] **Step 1: Run all tests across the monorepo**

Run: `pnpm test`
Expected output (last lines):
```
Test Files  N passed (N)
     Tests  75 passed (75)
```
Per-package breakdown after this plan: shared 10+10 = 20 (6 env + 10 sanction zod + 4 type tests in `types.test-d.ts`), db 2+10 = 12 (2 client + 10 sanction repo), bot 43. Total 75.

- [ ] **Step 2: Run typecheck across the monorepo**

Run: `pnpm typecheck`
Expected: exit 0 across all packages, no errors.

- [ ] **Step 3: Inspect the final file list**

Run: `git log --oneline feat/socle ^main` and `git diff --stat main...feat/socle`
Expected:
- New file: `packages/db/migrations/0002_sanctions.sql`
- New file: `packages/shared/src/sanction.ts`
- New file: `packages/shared/src/sanction.test.ts`
- Modified: `packages/shared/src/db.ts` (added types + extended `Db`)
- Modified: `packages/shared/src/index.ts` (re-export)
- New file: `packages/db/src/repositories/sanction.ts`
- New file: `packages/db/src/repositories/sanction.test.ts`
- New file: `packages/db/vitest.config.ts`
- Modified: `packages/db/src/client.ts` (câble `createSanctionRepo`)

- [ ] **Step 4: Sanity check the migration runs**

> This step requires the user's Supabase console — they apply the migration manually per CLAUDE.md. Do NOT script `psql` or run the SQL via `pnpm`. The task is: report to the user that the migration is ready, with the path, and remind them to apply it from the Supabase SQL editor.

Send the user:
- Path: `packages/db/migrations/0002_sanctions.sql`
- Reminder: "Apply this from the Supabase SQL editor. Verify with `select count(*) from sanction;` (should return 0)."

- [ ] **Step 5: Commit the spec alignment note (if needed)**

If any of the previous commits needed to align with the spec (e.g., a test list mismatch), commit it now. If everything matched on the first try, this step is a no-op.

---

## Out of Scope Reminder

This plan delivers the **data layer only**:
- ✅ Table + indexes + CHECK constraints
- ✅ Zod-validated DTO
- ✅ Typed `SanctionRepo` with 4 methods
- ✅ 20 unit tests (10 zod, 10 repo)

This plan does NOT deliver:
- ❌ A moderation module (sub-project C)
- ❌ Logs (sub-project B)
- ❌ Anti-raid (sub-project D)
- ❌ Slash commands
- ❌ Auto-expiry cron (intentional: "actif" is computed at read time)
- ❌ Auto-retention / purge (intentional: keep indefinitely)
- ❌ Discord API effects (ban / kick / mute-role) — the repo only persists data

The sub-projects B/C/D can now import `sanction` from `db` and call `createSanctionRepo` to write/read sanctions without any schema change.
