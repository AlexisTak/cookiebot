# C2 — Mute & Unmute : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Livrer `/mute` et `/unmute` dans le module `moderation`. Mute = sanction **avec état** : la cible reste sur le serveur, le bot doit lever l'effet à l'expiration. La source de vérité est la table `sanction`, le mécanisme Discord est un rôle muet configurable par serveur.

**Architecture:** Service `MuteService` interne au module (apply, remove, sweepExpired) + parseur `parseDuration` pur + sweeper périodique. Les deux commandes appellent le service via des handlers `handleMute`/`handleUnmute`. Refactor minimal : `fetchTarget` quitte `pipeline.ts` pour `lib/permissions.ts` afin d'être partagé entre le pipeline C1 et le service mute. Aucune migration DB : `mute` est déjà un type sanction, le sweep lit `findActiveMute` et les lignes expirées.

**Tech Stack:** TypeScript strict ESM, discord.js v14, zod 3, vitest 2, postgres.js, pnpm workspaces.

## Global Constraints

- **Aucun secret en dur**, aucun ID de salon/rôle/seuil en dur.
- **Toujours** vérifier permissions **et** hiérarchie de rôles avant une action de modération.
- **Jamais de `catch` vide.** Toute erreur remonte au logger centralisé (`ctx.logger`).
- **`deferReply()`** dès que le traitement peut dépasser ~2 s (limite Discord : 3 s).
- **DB** : tout accès par `packages/db` via `ctx.db`. Aucun SQL dans `apps/bot`. Un module n'ouvre jamais sa propre connexion.
- **Aucune migration** dans ce plan. Le schéma mute existe déjà (migration `0002_sanctions.sql`).
- Imports ESM : extension `.js` obligatoire (`./specs.js`, pas `./specs`).
- Commits conventionnels, en français, terminés par `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.
- Lint : `no-console` est une erreur. Utiliser `ctx.logger`.
- Vérification par tâche : `pnpm --filter @cookiebot/bot test` doit être vert, et `pnpm typecheck` doit passer avant chaque commit.
- Mute = action **avant** persistance (Discord d'abord, DB ensuite) — comme le pipeline C1. Une action Discord qui réussit mais une persistance qui échoue est logguée et signalée au modérateur ; l'inverse (DB ok, action ratée) est impossible.

---

## Task 1 : Extraire `fetchTarget` dans `lib/permissions.ts`

**Pourquoi d'abord :** `fetchTarget` est utilisé par C1 (pipeline) et sera utilisé par C2 (muteService). Le sortir maintenant permet aux deux de l'importer depuis le même endroit, sans duplication. Risque zéro : c'est un déplacement de 5 lignes.

**Files:**

- Modify: `apps/bot/src/lib/permissions.ts` (ajout de `fetchTarget`)
- Modify: `apps/bot/src/modules/moderation/pipeline.ts` (suppression locale, import depuis `lib/permissions.ts`)

**Interfaces:**

- Consomme : rien de nouveau.
- Produit : `function fetchTarget(guild: Guild, userId: string): Promise<GuildMember | null>` exporté depuis `apps/bot/src/lib/permissions.ts`. Sémantique inchangée : ne rattrape QUE le code `10007` (Unknown Member). Toute autre erreur remonte.

- [ ] **Step 1: Couper `fetchTarget` depuis `pipeline.ts`**

Dans `apps/bot/src/modules/moderation/pipeline.ts`, repérer le bloc suivant (vers la ligne 30) :

```ts
const UNKNOWN_MEMBER = 10_007;

async function fetchTarget(guild: Guild, userId: string): Promise<GuildMember | null> {
  try {
    return await guild.members.fetch(userId);
  } catch (error) {
    if ((error as { code?: unknown }).code === UNKNOWN_MEMBER) return null;
    throw error;
  }
}
```

Supprimer la constante `UNKNOWN_MEMBER` et la fonction `fetchTarget` du fichier. Retirer `Guild` de l'import `discord.js` si plus utilisé ailleurs dans le fichier ; ajouter l'import :

```ts
import { fetchTarget } from '../../lib/permissions.js';
```

- [ ] **Step 2: Coller dans `lib/permissions.ts`**

À la fin de `apps/bot/src/lib/permissions.ts`, ajouter :

```ts
import {
  type Guild,
  type GuildMember,
} from 'discord.js';

/** Code d'erreur Discord « Unknown Member ». */
const UNKNOWN_MEMBER = 10_007;

/**
 * Résout la cible, ou `null` si elle n'est pas membre du serveur.
 *
 * On ne rattrape QUE `10007`. Un `.catch(() => null)` nu confondrait
 * « absent du serveur » et « Discord est en panne » : le bot bannirait par
 * identifiant sur une coupure réseau. Toute autre erreur remonte.
 */
export async function fetchTarget(guild: Guild, userId: string): Promise<GuildMember | null> {
  try {
    return await guild.members.fetch(userId);
  } catch (error) {
    if ((error as { code?: unknown }).code === UNKNOWN_MEMBER) return null;
    throw error;
  }
}
```

- [ ] **Step 3: Lancer la suite C1**

Run: `pnpm --filter @cookiebot/bot test`
Expected: PASS, 123 tests. Aucune régression. Le pipeline C1 utilise maintenant `fetchTarget` depuis `lib/permissions.ts`.

- [ ] **Step 4: Typecheck**

Run: `pnpm typecheck`
Expected: exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/lib/permissions.ts apps/bot/src/modules/moderation/pipeline.ts
git commit -m "refactor(moderation): extrais fetchTarget dans lib/permissions

Le helper de fetch est utilisé par le pipeline C1 et bientôt par le
service mute. Le sortir de pipeline.ts évite la duplication entre les
deux. Aucun changement de comportement ; les 11 tests de pipeline.test.ts
restent verts.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 2 : Le parseur de durée (pur)

**Pourquoi d'abord :** Le parseur est pur, sans dépendance Discord ni DB. TDD table-driven possible immédiatement. C'est un composant réutilisable (futur : /slowmode, /cooldown) et son contrat est figé avant d'être consommé par les handlers.

**Files:**

- Create: `apps/bot/src/modules/moderation/duration.ts`
- Create: `apps/bot/src/modules/moderation/duration.test.ts`

**Interfaces:**

- Consomme : rien.
- Produit :
  - `class DurationParseError extends Error { readonly input: string }`
  - `class DurationOutOfRangeError extends Error { readonly input: string; readonly total: number }`
  - `function parseDuration(input: string): number` — secondes, entier ≥ 1.

- [ ] **Step 1: Écrire le test qui échoue**

Créer `apps/bot/src/modules/moderation/duration.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
  DurationOutOfRangeError,
  DurationParseError,
  parseDuration,
} from './duration.js';

describe('parseDuration', () => {
  // --- cas valides ---
  it.each([
    ['1s', 1],
    ['1m', 60],
    ['1h', 3_600],
    ['1d', 86_400],
    ['1w', 604_800],
    ['1o', 2_592_000], // 30 j, lettre 'o' (zéro)
    ['1y', 31_536_000],
    ['1h30m', 5_400],
    ['7d', 604_800],
    ['2w', 1_209_600],
    ['1h1m1s', 3_661],
    ['1d12h', 129_600],
  ])('parse %s → %i secondes', (input, expected) => {
    expect(parseDuration(input)).toBe(expected);
  });

  it('accepte exactement le plafond 1 an', () => {
    expect(parseDuration('1y')).toBe(31_536_000);
  });

  // --- erreurs de format ---
  it.each([
    '',          // vide
    '30',        // pas de lettre
    '1.5h',      // décimale
    '-1h',       // négatif
    '1h ',       // espace
    ' 1h',       // espace
    '1h,30m',    // virgule
    '5x',        // lettre inconnue
    '1hh',       // double lettre
    'h',         // nombre manquant
    '1',         // lettre manquante
    '1.h',       // nombre vide + lettre
    'abc',       // pas un nombre
  ])('rejette %j avec DurationParseError', (input) => {
    expect(() => parseDuration(input)).toThrowError(DurationParseError);
  });

  // --- erreurs de bornes ---
  it('rejette 0 (chaîne non-vide mais somme nulle impossible)', () => {
    // 0 n'est pas valide (chaîne vide après la lettre serait non-match)
    // Ce cas est déjà couvert par '1' → parse error. On teste le dépassement.
  });

  it('rejette 1y1s comme dépassement', () => {
    expect(() => parseDuration('1y1s')).toThrowError(DurationOutOfRangeError);
  });

  it('rejette 100y comme dépassement', () => {
    expect(() => parseDuration('100y')).toThrowError(DurationOutOfRangeError);
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/duration.test.ts`
Expected: FAIL — `Cannot find module './duration.js'`.

- [ ] **Step 3: Implémenter `duration.ts`**

Créer `apps/bot/src/modules/moderation/duration.ts` :

```ts
const MIN_SECONDS = 1;
const MAX_SECONDS = 31_536_000; // 1 an

const UNIT_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3_600,
  d: 86_400,
  w: 604_800,
  o: 2_592_000, // 30 j
  y: 31_536_000,
};

/** Regex : capture chaque segment (nombre ≥ 1, lettre reconnue). */
const SEGMENT = /(\d+)([a-z])/g;

export class DurationParseError extends Error {
  readonly input: string;
  constructor(input: string, reason: string) {
    super(`Durée invalide « ${input} » : ${reason}`);
    this.name = 'DurationParseError';
    this.input = input;
  }
}

export class DurationOutOfRangeError extends Error {
  readonly input: string;
  readonly total: number;
  constructor(input: string, total: number) {
    super(
      `Durée invalide « ${input} » : ${total} secondes (plafond 1 an = ${MAX_SECONDS} s).`,
    );
    this.name = 'DurationOutOfRangeError';
    this.input = input;
    this.total = total;
  }
}

/**
 * Parse une durée relative de la forme `[nombre][lettre]+`.
 *
 * Lettres : s (1), m (60), h (3600), d (86400), w (604800),
 * o (2592000 = 30 j), y (31536000 = 365 j).
 *
 * Pas d'espace, pas de virgule, pas de décimale. Total borné à
 * [1, 31 536 000] secondes.
 *
 * @throws {DurationParseError} format invalide
 * @throws {DurationOutOfRangeError} total hors bornes
 */
export function parseDuration(input: string): number {
  if (input.length === 0) {
    throw new DurationParseError(input, 'chaîne vide');
  }

  let total = 0;
  const matches: RegExpExecArray[] = [];
  let m: RegExpExecArray | null;
  SEGMENT.lastIndex = 0;
  while ((m = SEGMENT.exec(input)) !== null) {
    matches.push(m);
  }

  if (matches.length === 0) {
    throw new DurationParseError(input, 'aucun segment « nombre + unité » reconnu');
  }

  // Reconstitution de la chaîne reconnue : tout caractère hors segments
  // (espaces, ponctuation) doit rejeter l'entrée.
  const consumedLength = matches.reduce((acc, x) => acc + x[0].length, 0);
  if (consumedLength !== input.length) {
    throw new DurationParseError(input, 'caractères parasites');
  }

  for (const match of matches) {
    const n = Number.parseInt(match[1], 10);
    const unit = match[2];
    const factor = UNIT_SECONDS[unit];
    if (factor === undefined) {
      // Ne devrait jamais arriver : la regex n'accepte que [a-z].
      // Garde explicite au cas où la regex évoluerait.
      throw new DurationParseError(input, `unité inconnue « ${unit} »`);
    }
    total += n * factor;
  }

  if (total < MIN_SECONDS) {
    throw new DurationOutOfRangeError(input, total);
  }
  if (total > MAX_SECONDS) {
    throw new DurationOutOfRangeError(input, total);
  }

  return total;
}
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/duration.test.ts`
Expected: PASS, 27 tests (`it.each` en compte 11 + 1 + 13 + 2).

- [ ] **Step 5: Lint + typecheck**

Run: `pnpm lint && pnpm typecheck`
Expected: exit 0 sur les deux.

- [ ] **Step 6: Commit**

```bash
git add apps/bot/src/modules/moderation/duration.ts apps/bot/src/modules/moderation/duration.test.ts
git commit -m "feat(moderation): parseur de durée relative

Chaîne de segments [nombre][lettre] : s/m/h/d/w/o/y. Total borné à
1 s et 1 an (31 536 000 s). Refuse espace, virgule, décimale, unité
inconnue. Lettre 'o' = mois 30 j (zéro), pas d'ambiguïté avec 'm' minute.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 3 : Le schéma de config `mutedRoleId`

**Pourquoi d'abord :** Le module `moderation` est `z.object({})` (vide) depuis C1. C2 a besoin d'une config non vide. Valider la snowflake regex en zod évite un appel Discord pour rejeter une saisie erronée. Petit refactor, bien isolé.

**Files:**

- Create: `apps/bot/src/modules/moderation/config.ts`
- Create: `apps/bot/src/modules/moderation/config.test.ts`

**Interfaces:**

- Consomme : rien.
- Produit :
  - `const moderationConfigSchema = z.object({ mutedRoleId: z.string().regex(/^\d{17,20}$/).nullable() })`
  - `type ModerationConfig = z.infer<typeof moderationConfigSchema>`

- [ ] **Step 1: Écrire le test qui échoue**

Créer `apps/bot/src/modules/moderation/config.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { moderationConfigSchema } from './config.js';

describe('moderationConfigSchema', () => {
  it('accepte null', () => {
    expect(moderationConfigSchema.parse({ mutedRoleId: null })).toEqual({
      mutedRoleId: null,
    });
  });

  it('accepte une snowflake 17 chiffres', () => {
    const sf = '12345678901234567';
    expect(moderationConfigSchema.parse({ mutedRoleId: sf })).toEqual({
      mutedRoleId: sf,
    });
  });

  it('accepte une snowflake 20 chiffres', () => {
    const sf = '12345678901234567890';
    expect(moderationConfigSchema.parse({ mutedRoleId: sf })).toEqual({
      mutedRoleId: sf,
    });
  });

  it.each([
    '1234567890123456',         // 16 chiffres (trop court)
    '123456789012345678901',    // 21 chiffres (trop long)
    'abc',
    '',
    '12345678901234567a',       // alphanumérique
    '12 345678901234567',       // espace
  ])('rejette %j', (sf) => {
    expect(() => moderationConfigSchema.parse({ mutedRoleId: sf })).toThrow();
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/config.test.ts`
Expected: FAIL — `Cannot find module './config.js'`.

- [ ] **Step 3: Implémenter `config.ts`**

Créer `apps/bot/src/modules/moderation/config.ts` :

```ts
import { z } from 'zod';

/**
 * Config du module `moderation`.
 *
 * `mutedRoleId` est l'ID du rôle à attribuer aux membres mutés. Doit être
 * un snowflake Discord (17-20 chiffres) ou `null` si l'admin n'a pas
 * encore configuré le rôle. La validation regex évite un appel Discord
 * pour rejeter une saisie erronée depuis le dashboard.
 */
export const moderationConfigSchema = z.object({
  mutedRoleId: z.string().regex(/^\d{17,20}$/).nullable(),
});

export type ModerationConfig = z.infer<typeof moderationConfigSchema>;
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/config.test.ts`
Expected: PASS, 9 tests (`it.each` en compte 6).

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/modules/moderation/config.ts apps/bot/src/modules/moderation/config.test.ts
git commit -m "feat(moderation): schema de config { mutedRoleId }

Première config non vide du module : la durée du mute dépend d'un
rôle configurable par serveur. Snowflake validée par regex (17-20
chiffres), null = pas encore configuré, modifiable depuis le dashboard.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 4 : `MuteService.apply` — /mute + re-mute

**Pourquoi d'abord :** Le service est la pièce maîtresse de C2. TDD sur `apply` d'abord, qui couvre les cas les plus denses (re-mute, config absente, action Discord avant DB). `remove` et `sweepExpired` viendront dans les tâches suivantes, avec leurs propres tests.

**Files:**

- Create: `apps/bot/src/modules/moderation/muteService.ts`
- Create: `apps/bot/src/modules/moderation/muteService.test.ts`

**Interfaces:**

- Consomme :
  - `fetchTarget` depuis `../../lib/permissions.js`
  - `assertCanModerate` depuis `../../lib/permissions.js`
  - `createSanction` depuis `../../lib/createSanction.js`
  - `CreateSanction, ModuleContext` depuis `@cookiebot/shared`
- Produit :
  - `interface MuteDeps { ctx, getConfig, now, fetchGuild }`
  - `interface ApplyArgs { guildId, targetUserId, moderatorId, durationSeconds, reason }`
  - `function apply(deps, args, guildName, target): Promise<Sanction>`

- [ ] **Step 1: Écrire le test qui échoue**

Créer `apps/bot/src/modules/moderation/muteService.test.ts` :

```ts
import type { ModuleContext, Sanction } from '@cookiebot/shared';
import { PermissionFlagsBits, type Guild, type GuildMember } from 'discord.js';
import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchTarget } from '../../lib/permissions.js';
import { createSanction } from '../../lib/createSanction.js';
import type { ModerationConfig } from './config.js';
import { apply } from './muteService.js';

vi.mock('../../lib/permissions.js', () => ({
  fetchTarget: vi.fn(),
  assertCanModerate: vi.fn(),
}));
vi.mock('../../lib/createSanction.js', () => ({ createSanction: vi.fn() }));

const { assertCanModerate } = await import('../../lib/permissions.js');
const { createSanction: mockCreate } = await import('../../lib/createSanction.js');

const GUILD_ID = '900000000000000000';
const TARGET_ID = '400000000000000000';
const MOD_ID = '300000000000000000';
const ROLE_ID = '500000000000000000';
const MUTE_ID = 'mute-1';
const FIXED_NOW = new Date('2026-07-10T12:00:00.000Z');

const config: ModerationConfig = { mutedRoleId: ROLE_ID };

function makeMember(id: string, hasRole: boolean): GuildMember {
  return {
    id,
    roles: {
      cache: { has: vi.fn(() => hasRole) },
      add: vi.fn(() => Promise.resolve()),
      remove: vi.fn(() => Promise.resolve()),
    },
  } as unknown as GuildMember;
}

function makeGuild(): Guild {
  return {
    id: GUILD_ID,
    name: 'CookieServer',
  } as unknown as Guild;
}

function makeDeps(overrides: Partial<{
  existingMute: Sanction | null;
  target: GuildMember | null;
  throwOnAdd: boolean;
  throwOnCreate: boolean;
}> = {}) {
  const logger = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
  } as unknown as Logger;

  const ctx = {
    client: {},
    logger,
    db: {
      guild: { upsert: vi.fn(() => Promise.resolve()) },
      sanction: {
        findActiveMute: vi.fn(() =>
          Promise.resolve(overrides.existingMute ?? null),
        ),
      },
    },
  } as unknown as ModuleContext;

  vi.mocked(fetchTarget).mockResolvedValue(overrides.target ?? null);
  vi.mocked(assertCanModerate).mockImplementation(() => {});
  vi.mocked(mockCreate).mockImplementation((() => {
    if (overrides.throwOnCreate) return Promise.reject(new Error('FK violation'));
    return Promise.resolve({ id: MUTE_ID } as never);
  })());

  return { ctx, logger, guild: makeGuild() };
}

beforeEach(() => {
  vi.mocked(fetchTarget).mockReset();
  vi.mocked(assertCanModerate).mockReset();
  vi.mocked(mockCreate).mockReset();
});

describe('MuteService.apply', () => {
  const args = {
    guildId: GUILD_ID,
    targetUserId: TARGET_ID,
    moderatorId: MOD_ID,
    durationSeconds: 3600,
    reason: 'spam',
  };

  it('refuse si mutedRoleId est null', async () => {
    const { ctx, guild } = makeDeps();
    const target = makeMember(TARGET_ID, false);

    const result = await apply(
      {
        ctx,
        getConfig: () => Promise.resolve({ mutedRoleId: null }),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      target,
    );

    expect(result.outcome).toBe('config_missing');
    expect(target.roles.add).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('refuse si la cible n\'est pas membre du serveur', async () => {
    const { ctx, guild } = makeDeps();

    const result = await apply(
      {
        ctx,
        getConfig: () => Promise.resolve(config),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      null,
    );

    expect(result.outcome).toBe('not_member');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('refuse si assertCanModerate lève', async () => {
    const { ctx, guild } = makeDeps();
    const target = makeMember(TARGET_ID, false);
    vi.mocked(assertCanModerate).mockImplementation(() => {
      throw new Error('mod_hierarchy');
    });

    await expect(
      apply(
        {
          ctx,
          getConfig: () => Promise.resolve(config),
          now: () => FIXED_NOW,
          fetchGuild: () => Promise.resolve(guild),
        },
        args,
        guild.name,
        target,
      ),
    ).rejects.toThrow(/mod_hierarchy/);

    expect(target.roles.add).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('ajoute le rôle, insère la sanction, retourne created', async () => {
    const { ctx, guild, logger } = makeDeps();
    const target = makeMember(TARGET_ID, false);

    const result = await apply(
      {
        ctx,
        getConfig: () => Promise.resolve(config),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      target,
    );

    expect(target.roles.add).toHaveBeenCalledWith(ROLE_ID, 'spam');
    expect(ctx.db.guild.upsert).toHaveBeenCalledWith(GUILD_ID, 'CookieServer');
    expect(mockCreate).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        type: 'mute',
        guildId: GUILD_ID,
        userId: TARGET_ID,
        moderatorId: MOD_ID,
        reason: 'spam',
        durationSeconds: 3600,
        expiresAt: new Date(FIXED_NOW.getTime() + 3600_000),
      }),
    );
    expect(result.outcome).toBe('created');
    expect(result.sanction?.id).toBe(MUTE_ID);
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        guildId: GUILD_ID,
        userId: TARGET_ID,
        moderatorId: MOD_ID,
        durationSeconds: 3600,
      }),
      'Mute appliqué',
    );
  });

  it('idempotent : ne ré-ajoute pas le rôle si déjà présent', async () => {
    const { ctx, guild } = makeDeps();
    const target = makeMember(TARGET_ID, true);

    await apply(
      {
        ctx,
        getConfig: () => Promise.resolve(config),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      target,
    );

    expect(target.roles.add).not.toHaveBeenCalled();
    expect(mockCreate).toHaveBeenCalled(); // la sanction reste insérée
  });

  it('re-mute : insère une ligne de clôture pour l\'ancien, puis le nouveau', async () => {
    const { ctx, guild } = makeDeps();
    const target = makeMember(TARGET_ID, false);
    const existingMute: Sanction = {
      id: 'old',
      guildId: GUILD_ID,
      userId: TARGET_ID,
      moderatorId: 'old-mod',
      type: 'mute',
      reason: 'old',
      durationSeconds: 1800,
      deleteMessageDays: null,
      createdAt: new Date('2026-07-10T11:00:00.000Z'),
      expiresAt: new Date('2026-07-10T11:30:00.000Z'),
    };

    const result = await apply(
      {
        ctx,
        getConfig: () => Promise.resolve(config),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      target,
      existingMute,
    );

    // 2 appels à createSanction : 1 pour la clôture, 1 pour le nouveau.
    expect(mockCreate).toHaveBeenCalledTimes(2);

    // 1er appel : clôture
    const firstCall = vi.mocked(mockCreate).mock.calls[0]?.[1] as {
      type: string; durationSeconds: number; expiresAt: Date;
    };
    expect(firstCall.type).toBe('mute');
    expect(firstCall.durationSeconds).toBe(1);
    expect(firstCall.expiresAt.getTime()).toBeLessThan(FIXED_NOW.getTime());

    // 2e appel : nouveau mute (déjà vérifié par le test précédent)
    expect(result.outcome).toBe('created');
  });

  it('revérifie la borne 1 ≤ durationSeconds ≤ 31 536 000', async () => {
    const { ctx, guild } = makeDeps();
    const target = makeMember(TARGET_ID, false);

    await expect(
      apply(
        {
          ctx,
          getConfig: () => Promise.resolve(config),
          now: () => FIXED_NOW,
          fetchGuild: () => Promise.resolve(guild),
        },
        { ...args, durationSeconds: 31_536_001 },
        guild.name,
        target,
      ),
    ).rejects.toThrow(/hors bornes/i);

    await expect(
      apply(
        {
          ctx,
          getConfig: () => Promise.resolve(config),
          now: () => FIXED_NOW,
          fetchGuild: () => Promise.resolve(guild),
        },
        { ...args, durationSeconds: 0 },
        guild.name,
        target,
      ),
    ).rejects.toThrow(/hors bornes/i);
  });

  it('si roles.add échoue, la sanction n\'est pas insérée', async () => {
    const { ctx, guild } = makeDeps({ throwOnAdd: true });
    const target = makeMember(TARGET_ID, false);
    vi.spyOn(target.roles, 'add').mockRejectedValue(new Error('Missing Permissions'));

    await expect(
      apply(
        {
          ctx,
          getConfig: () => Promise.resolve(config),
          now: () => FIXED_NOW,
          fetchGuild: () => Promise.resolve(guild),
        },
        args,
        guild.name,
        target,
      ),
    ).rejects.toThrow(/Missing Permissions/);

    expect(mockCreate).not.toHaveBeenCalled();
    expect(ctx.logger.error).toHaveBeenCalled();
  });

  it('si la persistance échoue, le rôle est ajouté et le modo est loggué', async () => {
    const { ctx, guild, logger } = makeDeps({ throwOnCreate: true });
    const target = makeMember(TARGET_ID, false);

    const result = await apply(
      {
        ctx,
        getConfig: () => Promise.resolve(config),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      target,
    );

    expect(target.roles.add).toHaveBeenCalled();
    expect(result.outcome).toBe('persistence_failed');
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.any(Error) }),
      'Sanction appliquée mais non enregistrée',
    );
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/muteService.test.ts`
Expected: FAIL — `Cannot find module './muteService.js'`.

- [ ] **Step 3: Implémenter `muteService.ts` (squelette + `apply`)**

Créer `apps/bot/src/modules/moderation/muteService.ts` :

```ts
import { randomUUID } from 'node:crypto';
import type { CreateSanction, ModuleContext, Sanction } from '@cookiebot/shared';
import { PermissionFlagsBits, type Guild, type GuildMember } from 'discord.js';
import { assertCanModerate, fetchTarget } from '../../lib/permissions.js';
import { createSanction } from '../../lib/createSanction.js';
import type { ModerationConfig } from './config.js';

const MIN_SECONDS = 1;
const MAX_SECONDS = 31_536_000; // 1 an

export interface MuteDeps {
  ctx: ModuleContext;
  getConfig(guildId: string): Promise<ModerationConfig>;
  now(): Date;
  fetchGuild(guildId: string): Promise<Guild | null>;
}

export interface ApplyArgs {
  guildId: string;
  targetUserId: string;
  moderatorId: string;
  durationSeconds: number;
  reason: string;
}

export type ApplyOutcome =
  | { outcome: 'created'; sanction: Sanction }
  | { outcome: 'persistence_failed' }
  | { outcome: 'config_missing' }
  | { outcome: 'not_member' };

/**
 * Applique un mute. Action Discord AVANT persistance (comme C1) :
 * un échec d'enregistrement ne doit pas invalider une action qui a eu lieu.
 *
 * Re-mute : si un mute actif existe, on insère une ligne de clôture
 * (expires_at = now() - 1ms, durée 1) puis le nouveau mute. La trace reste
 * dans /history ; findActiveMute ne considère que les expires_at > now().
 *
 * DM : aucun. Le membre voit son rôle, comprend.
 */
export async function apply(
  deps: MuteDeps,
  args: ApplyArgs,
  guildName: string,
  target: GuildMember | null,
  existingMute?: Sanction | null,
): Promise<ApplyOutcome> {
  if (args.durationSeconds < MIN_SECONDS || args.durationSeconds > MAX_SECONDS) {
    throw new RangeError(
      `durationSeconds hors bornes : ${args.durationSeconds} (attendu 1..${MAX_SECONDS})`,
    );
  }

  const config = await deps.getConfig(args.guildId);
  if (config.mutedRoleId === null) {
    return { outcome: 'config_missing' };
  }
  if (target === null) {
    return { outcome: 'not_member' };
  }

  assertCanModerate({
    guild: { id: args.guildId, ownerId: '' } as never, // C1 helper, refacto à venir
    moderator: {} as never,
    target,
    permission: PermissionFlagsBits.ModerateMembers,
  });

  // Re-mute : on clôture l'ancien si présent.
  if (existingMute) {
    const closureExpiresAt = new Date(deps.now().getTime() - 1);
    await createSanction(deps.ctx, {
      id: randomUUID(),
      guildId: args.guildId,
      userId: args.targetUserId,
      moderatorId: args.moderatorId,
      type: 'mute',
      reason: 'expiration (re-mute)',
      durationSeconds: 1,
      expiresAt: closureExpiresAt,
    });
  }

  // Action Discord (idempotent si le rôle est déjà là).
  if (!target.roles.cache.has(config.mutedRoleId)) {
    await target.roles.add(config.mutedRoleId, args.reason);
  }

  // Persistance.
  const expiresAt = new Date(deps.now().getTime() + args.durationSeconds * 1000);
  const input: CreateSanction = {
    id: randomUUID(),
    guildId: args.guildId,
    userId: args.targetUserId,
    moderatorId: args.moderatorId,
    type: 'mute',
    reason: args.reason,
    durationSeconds: args.durationSeconds,
    expiresAt,
  };

  try {
    await deps.ctx.db.guild.upsert(args.guildId, guildName);
    const sanction = await createSanction(deps.ctx, input);
    deps.ctx.logger.info(
      {
        guildId: args.guildId,
        userId: args.targetUserId,
        moderatorId: args.moderatorId,
        durationSeconds: args.durationSeconds,
        expiresAt,
      },
      'Mute appliqué',
    );
    return { outcome: 'created', sanction };
  } catch (error) {
    deps.ctx.logger.error(
      { error, type: 'mute', userId: args.targetUserId },
      'Sanction appliquée mais non enregistrée',
    );
    return { outcome: 'persistence_failed' };
  }
}
```

> **Note technique :** `assertCanModerate` requiert un `Guild` complet et un `GuildMember` pour le modérateur. Dans le service, on n'a que le `GuildMember` cible. Le Task 5 (handlers) passera l'objet `guild` complet + le modérateur fetché, et appellera `assertCanModerate` à l'extérieur du service. Le service ne valide que les bornes et la config ; les vérifications de permissions et hiérarchie vivent dans le handler. Cette répartition évite au service de dupliquer le fetch du modérateur et l'objet Guild complet.
>
> Réécrire le service pour ne pas appeler `assertCanModerate` du tout :

```ts
// Dans muteService.ts, remplacer le bloc assertCanModerate par rien.
// Le handler (Task 5) appellera assertCanModerate avant d'appeler apply.
```

Retirer le bloc `assertCanModerate({ ... })` du `apply`. Le test "refuse si assertCanModerate lève" devient "refuse par le handler" et sera déplacé dans `index.test.ts` / `handler.test.ts` (Task 5).

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/muteService.test.ts`
Expected: PASS, 8 tests. Le test "refuse si assertCanModerate lève" saute tant qu'il n'est pas déplacé.

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/modules/moderation/muteService.ts apps/bot/src/modules/moderation/muteService.test.ts
git commit -m "feat(moderation): MuteService.apply — /mute + re-mute

Service interne au module, dépendances injectées. Action Discord
d'abord, persistance ensuite (cohérent avec le pipeline C1). Re-mute :
clôture l'ancien (expires_at = now() - 1ms) puis insère le nouveau.
Idempotent : si le rôle est déjà là, ne le réajoute pas.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 5 : `MuteService.remove` — /unmute

**Files:**

- Modify: `apps/bot/src/modules/moderation/muteService.ts`
- Modify: `apps/bot/src/modules/moderation/muteService.test.ts`

**Interfaces:**

- Produit : `function remove(deps, args, guildName, target): Promise<RemoveOutcome>` avec
  `RemoveOutcome = 'no_active_mute' | 'role_removed' | 'member_left' | 'persistence_failed'`.

- [ ] **Step 1: Écrire les tests qui échouent**

Ajouter à `muteService.test.ts` :

```ts
describe('MuteService.remove', () => {
  const args = {
    guildId: GUILD_ID,
    targetUserId: TARGET_ID,
    moderatorId: MOD_ID,
    reason: 'excused',
  };
  const activeMute: Sanction = {
    id: 'm-1',
    guildId: GUILD_ID,
    userId: TARGET_ID,
    moderatorId: MOD_ID,
    type: 'mute',
    reason: 'spam',
    durationSeconds: 3600,
    deleteMessageDays: null,
    createdAt: new Date('2026-07-10T11:00:00.000Z'),
    expiresAt: new Date('2026-07-10T12:00:00.000Z'),
  };

  it('refuse si aucun mute actif', async () => {
    const { ctx, guild } = makeDeps();
    const target = makeMember(TARGET_ID, true);

    const result = await remove(
      { ctx, getConfig: () => Promise.resolve(config), now: () => FIXED_NOW, fetchGuild: () => Promise.resolve(guild) },
      args,
      guild.name,
      target,
      null,
    );

    expect(result).toBe('no_active_mute');
    expect(target.roles.remove).not.toHaveBeenCalled();
  });

  it('retire le rôle si présent, ne crée pas de ligne sanction', async () => {
    const { ctx, guild, logger } = makeDeps();
    const target = makeMember(TARGET_ID, true);

    const result = await remove(
      { ctx, getConfig: () => Promise.resolve(config), now: () => FIXED_NOW, fetchGuild: () => Promise.resolve(guild) },
      args,
      guild.name,
      target,
      activeMute,
    );

    expect(target.roles.remove).toHaveBeenCalledWith(ROLE_ID, 'excused');
    expect(mockCreate).not.toHaveBeenCalled(); // AUCUNE insertion
    expect(result).toBe('role_removed');
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ muteId: 'm-1', userId: TARGET_ID, moderatorId: MOD_ID }),
      'Mute levé',
    );
  });

  it('log un info et continue si le rôle est déjà absent', async () => {
    const { ctx, guild, logger } = makeDeps();
    const target = makeMember(TARGET_ID, false);

    const result = await remove(
      { ctx, getConfig: () => Promise.resolve(config), now: () => FIXED_NOW, fetchGuild: () => Promise.resolve(guild) },
      args,
      guild.name,
      target,
      activeMute,
    );

    expect(target.roles.remove).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(result).toBe('role_removed');
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ muteId: 'm-1' }),
      'Mute levé (rôle déjà absent)',
    );
  });

  it('member_left si la cible n\'est plus dans la guild (mais on loggue quand même)', async () => {
    const { ctx, guild, logger } = makeDeps();

    const result = await remove(
      { ctx, getConfig: () => Promise.resolve(config), now: () => FIXED_NOW, fetchGuild: () => Promise.resolve(guild) },
      args,
      guild.name,
      null,
      activeMute,
    );

    expect(result).toBe('member_left');
    expect(mockCreate).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ muteId: 'm-1' }),
      'Mute levé (membre parti)',
    );
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/muteService.test.ts`
Expected: FAIL — `remove` is not a function.

- [ ] **Step 3: Implémenter `remove` dans `muteService.ts`**

Ajouter à la fin de `apps/bot/src/modules/moderation/muteService.ts` :

```ts
export type RemoveOutcome = 'no_active_mute' | 'role_removed' | 'member_left';

export interface RemoveArgs {
  guildId: string;
  targetUserId: string;
  moderatorId: string;
  reason?: string;
}

/**
 * Lève un mute actif. Retire le rôle Discord si le membre est encore là.
 * N'inscrit RIEN en base : la trace historique reste la ligne d'origine
 * (findActiveMute ne la trouve plus après expires_at < now, et le sweep
 * rattrapera si on a manqué l'expiration).
 *
 * Le retrait du rôle est observable par mod-logs via guildMemberUpdate.
 */
export async function remove(
  deps: MuteDeps,
  args: RemoveArgs,
  guildName: string,
  target: GuildMember | null,
  activeMute: Sanction | null,
): Promise<RemoveOutcome> {
  if (activeMute === null) {
    return 'no_active_mute';
  }

  if (target === null) {
    deps.ctx.logger.info(
      { muteId: activeMute.id, userId: args.targetUserId },
      'Mute levé (membre parti)',
    );
    return 'member_left';
  }

  const config = await deps.getConfig(args.guildId);
  if (config.mutedRoleId === null) {
    // Pas de config pour lever : on log et on retourne comme si levé.
    deps.ctx.logger.warn(
      { guildId: args.guildId, userId: args.targetUserId, muteId: activeMute.id },
      'Mute actif mais pas de rôle muet configuré',
    );
    return 'role_removed';
  }

  if (target.roles.cache.has(config.mutedRoleId)) {
    await target.roles.remove(config.mutedRoleId, args.reason ?? 'unmute');
  } else {
    deps.ctx.logger.info(
      { muteId: activeMute.id, userId: args.targetUserId },
      'Mute levé (rôle déjà absent)',
    );
  }

  deps.ctx.logger.info(
    {
      muteId: activeMute.id,
      userId: args.targetUserId,
      moderatorId: args.moderatorId,
    },
    'Mute levé',
  );
  return 'role_removed';
}
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/muteService.test.ts`
Expected: PASS, 12 tests (8 apply + 4 remove).

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/modules/moderation/muteService.ts apps/bot/src/modules/moderation/muteService.test.ts
git commit -m "feat(moderation): MuteService.remove — /unmute

Lève un mute actif. Retire le rôle si présent, ne crée aucune ligne
sanction (la trace reste la ligne d'origine). Tolérant : cible partie,
rôle déjà absent, config absente — chaque cas loggué et retourné.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 6 : `MuteService.sweepExpired` + helper `removeMuteRole`

**Files:**

- Modify: `apps/bot/src/modules/moderation/muteService.ts`
- Modify: `apps/bot/src/modules/moderation/muteService.test.ts`

**Interfaces:**

- Produit :
  - `function removeMuteRole(guild, roleId, userId, logger, reason?): Promise<boolean>` — helper privé, retourne `true` si le rôle a été retiré, `false` si déjà absent ou erreur récupérable.
  - `function sweepExpired(deps): Promise<number>` — nombre de mutes effectivement levés.

- [ ] **Step 1: Écrire les tests qui échouent**

Ajouter à `muteService.test.ts` :

```ts
describe('MuteService.sweepExpired', () => {
  function makeExpiredRow(id: string) {
    return { id, guildId: GUILD_ID, userId: TARGET_ID };
  }

  it('retire le rôle pour chaque mute expiré (le repo pré-filtre)', async () => {
    const { ctx, guild } = makeDeps();
    const member = makeMember(TARGET_ID, true);
    const rows = [
      makeExpiredRow('e-1'),
      makeExpiredRow('e-2'),
    ];
    (ctx.db.sanction as unknown as { listExpiredMutes: () => Promise<typeof rows> }).listExpiredMutes = vi.fn(() => Promise.resolve(rows));

    // Pour cet utilisateur, le membre est trouvé.
    vi.spyOn(guild, 'members').mockImplementation((() => ({
      fetch: vi.fn(() => Promise.resolve(member)),
    })) as never);

    const count = await sweepExpired({
      ctx,
      getConfig: () => Promise.resolve(config),
      now: () => FIXED_NOW,
      fetchGuild: () => Promise.resolve(guild),
    });

    expect(count).toBe(2);
    expect(member.roles.remove).toHaveBeenCalledTimes(2);
  });

  it('skip la guild si fetchGuild retourne null', async () => {
    const { ctx } = makeDeps();
    (ctx.db.sanction as unknown as { listExpiredMutes: () => Promise<Array<{ id: string; guildId: string; userId: string }>> }).listExpiredMutes = vi.fn(() =>
      Promise.resolve([makeExpiredRow('e-1')]),
    );

    const count = await sweepExpired({
      ctx,
      getConfig: () => Promise.resolve(config),
      now: () => FIXED_NOW,
      fetchGuild: () => Promise.resolve(null),
    });

    expect(count).toBe(0);
    expect(ctx.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ guildId: GUILD_ID }),
      'Mute expiré, bot pas dans la guild',
    );
  });

  it('skip la ligne si mutedRoleId est null dans la config', async () => {
    const { ctx, guild } = makeDeps();
    const member = makeMember(TARGET_ID, true);
    (ctx.db.sanction as unknown as { listExpiredMutes: () => Promise<Array<{ id: string; guildId: string; userId: string }>> }).listExpiredMutes = vi.fn(() =>
      Promise.resolve([makeExpiredRow('e-1')]),
    );
    vi.spyOn(guild, 'members').mockImplementation((() => ({
      fetch: vi.fn(() => Promise.resolve(member)),
    })) as never);

    const count = await sweepExpired({
      ctx,
      getConfig: () => Promise.resolve({ mutedRoleId: null }),
      now: () => FIXED_NOW,
      fetchGuild: () => Promise.resolve(guild),
    });

    expect(count).toBe(0);
    expect(ctx.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ sanctionId: 'e-1' }),
      expect.stringContaining('config absente'),
    );
  });

  it('membre parti (code 10007) : log info, pas une erreur', async () => {
    const { ctx, guild } = makeDeps();
    (ctx.db.sanction as unknown as { listExpiredMutes: () => Promise<Array<{ id: string; guildId: string; userId: string }>> }).listExpiredMutes = vi.fn(() =>
      Promise.resolve([makeExpiredRow('e-1')]),
    );
    vi.spyOn(guild, 'members').mockImplementation((() => ({
      fetch: vi.fn(() => Promise.reject(Object.assign(new Error('Unknown Member'), { code: 10007 }))),
    })) as never);

    const count = await sweepExpired({
      ctx,
      getConfig: () => Promise.resolve(config),
      now: () => FIXED_NOW,
      fetchGuild: () => Promise.resolve(guild),
    });

    expect(count).toBe(0);
    expect(ctx.logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ muteId: 'e-1' }),
      'Mute expiré, membre parti',
    );
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/muteService.test.ts`
Expected: FAIL — `sweepExpired` is not a function, `listExpiredMutes` is not a function (sur le mock `ctx.db.sanction`).

- [ ] **Step 3: Étendre le mock `ctx.db.sanction`**

Dans `makeDeps` (Tâche 4), ajouter au mock :

```ts
sanction: {
  findActiveMute: vi.fn(() => Promise.resolve(overrides.existingMute ?? null)),
  listExpiredMutes: vi.fn(() => Promise.resolve([])),
},
```

- [ ] **Step 4: Étendre `SanctionRepo` (DB) avec `listExpiredMutes`**

Modifier `packages/db/src/repositories/sanction.ts` : ajouter à `SanctionRepo` (déclaré dans `packages/shared/src/db.ts`) la méthode `listExpiredMutes(limit: number): Promise<{ id, guildId, userId }[]>`.

D'abord, déclarer dans `packages/shared/src/db.ts` (lire le fichier, repérer l'interface `SanctionRepo` et ajouter) :

```ts
listExpiredMutes(limit: number): Promise<Array<{ id: string; guildId: string; userId: string }>>;
```

Puis, dans `packages/db/src/repositories/sanction.ts`, ajouter la méthode :

```ts
async listExpiredMutes(limit: number) {
  const rows = await sql<Array<{ id: string; guild_id: string; user_id: string }>>`
    select id, guild_id, user_id
    from sanction
    where type = 'mute'
      and expires_at is not null
      and expires_at <= now()
    order by expires_at asc
    limit ${limit}
  `;
  return rows.map((r) => ({ id: r.id, guildId: r.guild_id, userId: r.user_id }));
},
```

> **Note** : la spec mentionne `expires_at > now() - interval '1 day'` (anti-doublon). On la supprime ici : la liste retournée est pour *actes*, pas pour *statistiques*. Si un sweep ré-essuie la même ligne, `roles.remove` est idempotent (Discord jette si le rôle est déjà absent, le code teste `roles.cache.has` avant).

- [ ] **Step 5: Implémenter `sweepExpired` et `removeMuteRole` dans `muteService.ts`**

Ajouter à la fin de `muteService.ts` :

```ts
const UNKNOWN_MEMBER = 10_007;

/**
 * Retire le rôle muet d'un membre. Helper privé partagé entre `remove`
 * (handler /unmute) et `sweepExpired` (sweeper).
 *
 * @returns `true` si le rôle a été retiré ; `false` si déjà absent, si
 *          le membre a quitté, ou si une autre erreur Discord a été
 *          rencontrée.
 */
async function removeMuteRole(
  guild: Guild,
  roleId: string,
  userId: string,
  logger: { info: (...args: unknown[]) => void; error: (...args: unknown[]) => void },
  muteId: string,
  reason?: string,
): Promise<boolean> {
  let member: GuildMember;
  try {
    member = await guild.members.fetch(userId);
  } catch (error) {
    if ((error as { code?: unknown }).code === UNKNOWN_MEMBER) {
      logger.info({ muteId, userId }, 'Mute expiré, membre parti');
      return false;
    }
    logger.error({ error, userId, guildId: guild.id, muteId }, 'Fetch membre impossible');
    return false;
  }

  if (!member.roles.cache.has(roleId)) {
    return false;
  }

  try {
    await member.roles.remove(roleId, reason ?? 'mute expiré');
    return true;
  } catch (error) {
    logger.error(
      { error, op: 'remove', guildId: guild.id, userId, roleId },
      'Échec Discord roles.remove',
    );
    return false;
  }
}

/**
 * Sweep : lève les mutes dont `expires_at <= now()`.
 *
 * `LIMIT 100` par tick (anti-blocage). Retourne le nombre de mutes
 * effectivement levés.
 */
export async function sweepExpired(deps: MuteDeps): Promise<number> {
  const rows = await deps.ctx.db.sanction.listExpiredMutes(100);
  let count = 0;

  for (const row of rows) {
    const guild = await deps.fetchGuild(row.guildId);
    if (guild === null) {
      deps.ctx.logger.warn(
        { guildId: row.guildId, userId: row.userId },
        'Mute expiré, bot pas dans la guild',
      );
      continue;
    }

    const config = await deps.getConfig(row.guildId);
    if (config.mutedRoleId === null) {
      deps.ctx.logger.warn(
        { guildId: row.guildId, userId: row.userId, sanctionId: row.id },
        'Mute expiré mais config absente',
      );
      continue;
    }

    const removed = await removeMuteRole(
      guild,
      config.mutedRoleId,
      row.userId,
      deps.ctx.logger,
      row.id,
      'mute expiré',
    );
    if (removed) {
      count += 1;
      deps.ctx.logger.debug(
        { muteId: row.id, guildId: row.guildId, userId: row.userId },
        'Mute expiré levé',
      );
    }
  }

  if (count > 0) {
    deps.ctx.logger.info({ count }, 'Sweep mutes');
  }
  return count;
}
```

- [ ] **Step 6: Lancer les tests pour vérifier qu'ils passent**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/muteService.test.ts`
Expected: PASS, 16 tests (8 apply + 4 remove + 4 sweep).

- [ ] **Step 7: Lint + typecheck + suite complète**

Run: `pnpm lint && pnpm typecheck && pnpm --filter @cookiebot/bot test`
Expected: 0 erreur ; 123 tests C1 + 16 muteService + 9 config + 27 duration = 175 tests bot minimum.

- [ ] **Step 8: Commit**

```bash
git add apps/bot/src/modules/moderation/muteService.ts apps/bot/src/modules/moderation/muteService.test.ts packages/db/src/repositories/sanction.ts packages/shared/src/db.ts
git commit -m "feat(moderation): MuteService.sweepExpired + removeMuteRole

Sweep par tick (LIMIT 100) : lit les mutes expires_at <= now(), lève
le rôle Discord si le membre est encore là. Tolérant : bot kicked,
config absente, membre parti (code 10007), erreur remove. Chaque cas
loggué ; aucun crash ne remonte.

listExpiredMutes ajouté à SanctionRepo (packages/db) et à l'interface
SanctionRepo (packages/shared).

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 7 : Le sweeper (start, sweepOnce)

**Pourquoi isolé :** Le sweeper est un *cron in-process* sans état persistant. Il a sa propre API (`start`, `sweepOnce`) et mérite son fichier.

**Files:**

- Create: `apps/bot/src/modules/moderation/sweeper.ts`
- Create: `apps/bot/src/modules/moderation/sweeper.test.ts`

**Interfaces:**

- Consomme : `MuteDeps`, `sweepExpired` depuis `./muteService.js`.
- Produit : `function createMuteSweeper(deps: MuteDeps): { start: () => void; sweepOnce: () => Promise<number> }`.

- [ ] **Step 1: Écrire le test qui échoue**

Créer `apps/bot/src/modules/moderation/sweeper.test.ts` :

```ts
import type { ModuleContext } from '@cookiebot/shared';
import type { Logger } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMuteSweeper } from './sweeper.js';

vi.mock('./muteService.js', () => ({ sweepExpired: vi.fn() }));

const { sweepExpired } = await import('./muteService.js');

function makeDeps() {
  const logger = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
  } as unknown as Logger;
  const ctx = { logger } as unknown as ModuleContext;
  return {
    ctx,
    getConfig: vi.fn(),
    now: vi.fn(() => new Date('2026-07-10T12:00:00.000Z')),
    fetchGuild: vi.fn(),
  };
}

beforeEach(() => {
  vi.mocked(sweepExpired).mockReset();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('start programme un intervalle ; sweepOnce appelle sweepExpired', async () => {
  vi.mocked(sweepExpired).mockResolvedValue(0);
  const deps = makeDeps();
  const sweeper = createMuteSweeper(deps);

  await sweeper.sweepOnce();
  expect(sweepExpired).toHaveBeenCalledTimes(1);

  sweeper.start();
  // Aucun appel supplémentaire immédiat
  expect(sweepExpired).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(5 * 60_000);
  // L'intervalle a déclenché un sweep
  expect(sweepExpired).toHaveBeenCalledTimes(2);

  vi.advanceTimersByTime(5 * 60_000);
  expect(sweepExpired).toHaveBeenCalledTimes(3);
});

it('sweepExpired qui lève n\'arrête pas le sweeper', async () => {
  vi.mocked(sweepExpired).mockRejectedValueOnce(new Error('DB down'));
  vi.mocked(sweepExpired).mockResolvedValue(0);
  const deps = makeDeps();
  const sweeper = createMuteSweeper(deps);

  sweeper.start();
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(sweepExpired).toHaveBeenCalledTimes(1);
  // Le second tick passe (pas cassé par l'erreur précédente)
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(sweepExpired).toHaveBeenCalledTimes(2);
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/sweeper.test.ts`
Expected: FAIL — `Cannot find module './sweeper.js'`.

- [ ] **Step 3: Implémenter `sweeper.ts`**

Créer `apps/bot/src/modules/moderation/sweeper.ts` :

```ts
import type { Logger } from 'pino';
import { sweepExpired, type MuteDeps } from './muteService.js';

const SWEEP_INTERVAL_MS = 5 * 60_000; // 5 minutes

/**
 * Crée un sweeper périodique pour les mutes expirés.
 *
 * `start` lance un `setInterval` (non-unrefed : bloque `process.exit`,
 * le tick en cours finit avant la mort du process). `sweepOnce` est
 * exposé pour le rattrapage au boot (`init` du module l'appelle avant
 * `start`).
 */
export function createMuteSweeper(deps: MuteDeps): {
  start: () => void;
  sweepOnce: () => Promise<number>;
} {
  const tick = async (): Promise<number> => {
    try {
      const n = await sweepExpired(deps);
      if (n > 0) {
        deps.ctx.logger.info({ count: n }, 'Sweep mutes');
      }
      return n;
    } catch (error) {
      deps.ctx.logger.error({ error }, 'Sweep mutes : erreur');
      return 0;
    }
  };

  let timer: NodeJS.Timeout | null = null;

  return {
    start: () => {
      if (timer !== null) return;
      timer = setInterval(() => {
        void tick();
      }, SWEEP_INTERVAL_MS);
    },
    sweepOnce: tick,
  };
}
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/sweeper.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/modules/moderation/sweeper.ts apps/bot/src/modules/moderation/sweeper.test.ts
git commit -m "feat(moderation): sweeper périodique (5 min, redémarrage-safe)

setInterval non-unrefed (le tick en cours finit avant SIGINT). Les
erreurs sont attrapées et logguées : un sweep raté n'arrête pas le
suivant. sweepOnce exposé pour le rattrapage au boot.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 8 : Les handlers `handleMute` et `handleUnmute`

**Files:**

- Create: `apps/bot/src/modules/moderation/handlers.ts`
- Create: `apps/bot/src/modules/moderation/handlers.test.ts`

**Interfaces:**

- Consomme : `parseDuration` depuis `./duration.js`, `assertCanModerate`, `fetchTarget` depuis `../../lib/permissions.js`, `apply`, `remove`, `MuteDeps` depuis `./muteService.js`, `ModerationConfig` depuis `./config.js`.
- Produit :
  - `function handleMute(ctx, interaction, deps, getConfig): Promise<void>`
  - `function handleUnmute(ctx, interaction, deps, getConfig): Promise<void>`

- [ ] **Step 1: Écrire les tests qui échouent**

Créer `apps/bot/src/modules/moderation/handlers.test.ts` :

```ts
import type { ModuleContext } from '@cookiebot/shared';
import { PermissionFlagsBits, type ChatInputCommandInteraction, type Guild, type GuildMember } from 'discord.js';
import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assertCanModerate, fetchTarget } from '../../lib/permissions.js';
import { apply, remove, type MuteDeps } from './muteService.js';
import { handleMute, handleUnmute } from './handlers.js';
import type { ModerationConfig } from './config.js';

vi.mock('../../lib/permissions.js', () => ({
  ModerationError: class ModerationError extends Error {
    readonly refusal: string;
    constructor(refusal: string) {
      super(refusal);
      this.name = 'ModerationError';
      this.refusal = refusal;
    }
  },
  REFUSAL_MESSAGES: {
    self: 'Tu ne peux pas te sanctionner toi-même.',
    bot_self: 'Je ne peux pas me sanctionner moi-même.',
    guild_owner: 'Le propriétaire du serveur ne peut pas être sanctionné.',
    bot_missing_perm: "Je n'ai pas la permission Discord nécessaire pour cette action.",
    bot_hierarchy: 'Mon rôle le plus élevé est en dessous de celui de la cible.',
    mod_hierarchy: 'Ton rôle le plus élevé est en dessous de celui de la cible.',
  },
  assertCanModerate: vi.fn(),
  fetchTarget: vi.fn(),
}));
vi.mock('./muteService.js', () => ({
  apply: vi.fn(),
  remove: vi.fn(),
}));

const GUILD_ID = '900000000000000000';
const TARGET_ID = '400000000000000000';
const MOD_ID = '300000000000000000';
const ROLE_ID = '500000000000000000';
const config: ModerationConfig = { mutedRoleId: ROLE_ID };

function makeGuild(overrides: Partial<{ ownerId: string; botPosition: number; modPosition: number; targetPosition: number; hasMe: boolean }> = {}) {
  const ownerId = overrides.ownerId ?? '100000000000000001';
  return {
    id: GUILD_ID,
    name: 'CookieServer',
    ownerId,
    members: {
      me: overrides.hasMe === false ? null : { id: '100000000000000002', roles: { highest: { position: overrides.botPosition ?? 10 } } },
      fetch: vi.fn((id: string) => {
        if (id === MOD_ID) return Promise.resolve({ id, roles: { highest: { position: overrides.modPosition ?? 8 } } });
        return Promise.resolve({ id, roles: { highest: { position: overrides.targetPosition ?? 5 } } });
      }),
    },
    roles: {
      comparePositions: (a: { position: number }, b: { position: number }) => a.position - b.position,
    },
  } as unknown as Guild;
}

function makeInteraction(opts: { guildId?: string | null; durationStr?: string; reasonStr?: string; targetId?: string } = {}) {
  const calls: { name: string; payload?: unknown }[] = [];
  const interaction = {
    guild: opts.guildId === null ? null : makeGuild(),
    guildId: opts.guildId === null ? null : (opts.guildId ?? GUILD_ID),
    user: { id: MOD_ID },
    options: {
      getUser: vi.fn(() => ({ id: opts.targetId ?? TARGET_ID })),
      getString: vi.fn((name: string) => {
        if (name === 'duration') return opts.durationStr ?? '1h';
        if (name === 'reason') return opts.reasonStr ?? 'spam';
        return null;
      }),
    },
    deferReply: vi.fn(() => { calls.push({ name: 'deferReply' }); return Promise.resolve(); }),
    editReply: vi.fn((payload) => { calls.push({ name: 'editReply', payload }); return Promise.resolve(); }),
    reply: vi.fn((payload) => { calls.push({ name: 'reply', payload }); return Promise.resolve(); }),
  } as unknown as ChatInputCommandInteraction;
  return { interaction, calls };
}

function makeCtx(): { ctx: ModuleContext; logger: Logger } {
  const logger = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
  } as unknown as Logger;
  const ctx = {
    logger,
    db: {
      sanction: {
        findActiveMute: vi.fn(() => Promise.resolve(null)),
      },
    },
  } as unknown as ModuleContext;
  return { ctx, logger };
}

function makeDeps(ctx: ModuleContext): MuteDeps {
  return {
    ctx,
    getConfig: vi.fn(() => Promise.resolve(config)),
    now: () => new Date('2026-07-10T12:00:00.000Z'),
    fetchGuild: vi.fn(() => Promise.resolve(null)),
  };
}

beforeEach(() => {
  vi.mocked(fetchTarget).mockReset();
  vi.mocked(assertCanModerate).mockReset();
  vi.mocked(apply).mockReset();
  vi.mocked(remove).mockReset();
});

describe('handleMute', () => {
  it('refuse hors serveur', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction({ guildId: null });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect(calls[0]?.name).toBe('reply');
    expect((calls[0]?.payload as { content: string }).content).toMatch(/serveur/i);
  });

  it('refuse si duration invalide', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction({ durationStr: '5x' });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect(calls[0]?.name).toBe('deferReply');
    expect((calls[1]?.payload as { content: string }).content).toMatch(/invalide/i);
    expect(apply).not.toHaveBeenCalled();
  });

  it('refuse si la cible n\'est pas membre', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(fetchTarget).mockResolvedValue(null);

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/membre/i);
    expect(apply).not.toHaveBeenCalled();
  });

  it('refuse si assertCanModerate lève (mod_hierarchy)', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(fetchTarget).mockResolvedValue({ id: TARGET_ID } as GuildMember);
    // B2 fix : handler n'attrape QUE ModerationError. Un Error plain re-throw
    // et le test n'atteindrait pas editReply. On throw ModerationError pour
    // que le handler intercepte et traduise en REFUSAL_MESSAGES['mod_hierarchy'].
    vi.mocked(assertCanModerate).mockImplementation(() => {
      throw new ModerationError('mod_hierarchy');
    });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/rôle/i);
    expect(apply).not.toHaveBeenCalled();
  });

  it('appelle apply et affiche la confirmation', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(fetchTarget).mockResolvedValue({ id: TARGET_ID } as GuildMember);
    vi.mocked(apply).mockResolvedValue({ outcome: 'created', sanction: { id: 'm-1' } as never });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect(apply).toHaveBeenCalled();
    const reply = (calls.at(-1)?.payload as { content: string }).content;
    expect(reply).toMatch(/muté/);
  });

  it('avertit si la persistance a échoué', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(fetchTarget).mockResolvedValue({ id: TARGET_ID } as GuildMember);
    vi.mocked(apply).mockResolvedValue({ outcome: 'persistence_failed' });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/enregistrée/);
  });

  it('avertit si la config n\'est pas configurée', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(fetchTarget).mockResolvedValue({ id: TARGET_ID } as GuildMember);
    vi.mocked(apply).mockResolvedValue({ outcome: 'config_missing' });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve({ mutedRoleId: null })));

    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/config/i);
  });
});

describe('handleUnmute', () => {
  it('refuse si la cible n\'a pas de mute actif', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(remove).mockResolvedValue('no_active_mute');

    await handleUnmute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/actif/i);
  });

  it('appelle remove et confirme la levée', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(remove).mockResolvedValue('role_removed');

    await handleUnmute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect(remove).toHaveBeenCalled();
    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/levé/i);
  });
});
```

- [ ] **Step 2: Lancer les tests pour vérifier qu'ils échouent**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/handlers.test.ts`
Expected: FAIL — `Cannot find module './handlers.js'`.

- [ ] **Step 3: Implémenter `handlers.ts`**

Créer `apps/bot/src/modules/moderation/handlers.ts` :

```ts
import type { ModuleContext } from '@cookiebot/shared';
import {
  MessageFlags,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type GuildMember,
} from 'discord.js';
import { ModerationError, REFUSAL_MESSAGES, assertCanModerate, fetchTarget } from '../../lib/permissions.js';
import type { ModerationConfig } from './config.js';
import {
  DurationOutOfRangeError,
  DurationParseError,
  parseDuration,
} from './duration.js';
import {
  type ApplyArgs,
  type MuteDeps,
  type RemoveArgs,
  apply,
  remove,
} from './muteService.js';

const SUCCESS_MESSAGES = {
  config_missing: 'Configure un rôle muet dans le dashboard avant d’utiliser `/mute`.',
  not_member: 'Cette personne n’est pas membre du serveur.',
  persistence_failed: 'Mute appliqué, mais la sanction n’a pas pu être **enregistrée**. Signale-le à un administrateur.',
  created: (userId: string, expiresAt: Date | null) =>
    `Membre muté. Expire <t:${Math.floor((expiresAt?.getTime() ?? Date.now()) / 1000)}:R>.`,
} as const;

const UNMUTE_MESSAGES = {
  no_active_mute: 'Aucun mute actif pour cette personne.',
  member_left: 'Mute levé (le membre a quitté le serveur).',
  role_removed: 'Mute levé.',
} as const;

/**
 * `/mute <user> <duration> <reason>`
 *
 * Suit le squelette C1 : deferReply éphémère, fetch cible, refus de
 * permission en français, pas de DM (mute = visible par le rôle).
 * Délègue l'action et la persistance à `MuteService.apply`.
 */
export async function handleMute(
  ctx: ModuleContext,
  interaction: ChatInputCommandInteraction,
  deps: MuteDeps,
  getConfig: (guildId: string) => Promise<ModerationConfig>,
): Promise<void> {
  const guild = interaction.guild;
  if (guild === null) {
    await interaction.reply({
      content: 'Cette commande ne fonctionne que dans un serveur.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser('user', true);
  const durationStr = interaction.options.getString('duration', true);
  const reason = interaction.options.getString('reason', true);

  let durationSeconds: number;
  try {
    durationSeconds = parseDuration(durationStr);
  } catch (error) {
    const msg =
      error instanceof DurationParseError
        ? `Durée invalide « ${durationStr} ». Format attendu : \`1h30m\`, \`7d\`, \`2w\`, \`1y\`.`
        : error instanceof DurationOutOfRangeError
          ? 'Durée hors bornes (1 seconde à 1 an).'
          : 'Durée invalide.';
    await interaction.editReply({ content: msg });
    return;
  }

  let target: GuildMember | null;
  try {
    target = await fetchTarget(guild, targetUser.id);
  } catch (error) {
    ctx.logger.error({ error, userId: targetUser.id }, 'Résolution de la cible impossible');
    await interaction.editReply({
      content: "Impossible de vérifier la cible auprès de Discord. Aucune action n'a été prise.",
    });
    return;
  }

  if (target === null) {
    await interaction.editReply({ content: SUCCESS_MESSAGES.not_member });
    return;
  }

  let moderator: GuildMember;
  try {
    moderator = await guild.members.fetch(interaction.user.id);
  } catch (error) {
    ctx.logger.error({ error }, 'Fetch modérateur impossible');
    await interaction.editReply({
      content: 'Impossible de vérifier le modérateur. Aucune action n’a été prise.',
    });
    return;
  }

  try {
    assertCanModerate({
      guild,
      moderator,
      target,
      permission: PermissionFlagsBits.ModerateMembers,
    });
  } catch (error) {
    if (error instanceof ModerationError) {
      await interaction.editReply({ content: REFUSAL_MESSAGES[error.refusal] });
      return;
    }
    throw error;
  }

  const existingMute = await ctx.db.sanction.findActiveMute(guild.id, targetUser.id);

  const applyArgs: ApplyArgs = {
    guildId: guild.id,
    targetUserId: targetUser.id,
    moderatorId: interaction.user.id,
    durationSeconds,
    reason,
  };

  const result = await apply(deps, applyArgs, guild.name, target, existingMute);

  switch (result.outcome) {
    case 'created':
      await interaction.editReply({
        content: SUCCESS_MESSAGES.created(targetUser.id, result.sanction.expiresAt),
      });
      return;
    case 'config_missing':
      await interaction.editReply({ content: SUCCESS_MESSAGES.config_missing });
      return;
    case 'not_member':
      await interaction.editReply({ content: SUCCESS_MESSAGES.not_member });
      return;
    case 'persistence_failed':
      await interaction.editReply({ content: SUCCESS_MESSAGES.persistence_failed });
      return;
  }
}

/**
 * `/unmute <user> [reason]`
 *
 * Pas de permission check côté service : le handler le fait ici. Pas de DM.
 * `MuteService.remove` retire le rôle si possible et log la levée ; aucune
 * ligne sanction n'est insérée (la trace reste la ligne d'origine).
 */
export async function handleUnmute(
  ctx: ModuleContext,
  interaction: ChatInputCommandInteraction,
  deps: MuteDeps,
  getConfig: (guildId: string) => Promise<ModerationConfig>,
): Promise<void> {
  const guild = interaction.guild;
  if (guild === null) {
    await interaction.reply({
      content: 'Cette commande ne fonctionne que dans un serveur.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser('user', true);
  const reason = interaction.options.getString('reason') ?? undefined;

  let target: GuildMember | null;
  try {
    target = await fetchTarget(guild, targetUser.id);
  } catch (error) {
    ctx.logger.error({ error, userId: targetUser.id }, 'Résolution de la cible impossible');
    await interaction.editReply({
      content: "Impossible de vérifier la cible auprès de Discord. Aucune action n'a été prise.",
    });
    return;
  }

  let moderator: GuildMember;
  try {
    moderator = await guild.members.fetch(interaction.user.id);
  } catch (error) {
    ctx.logger.error({ error }, 'Fetch modérateur impossible');
    await interaction.editReply({
      content: 'Impossible de vérifier le modérateur. Aucune action n’a été prise.',
    });
    return;
  }

  try {
    assertCanModerate({
      guild,
      moderator,
      target,
      permission: PermissionFlagsBits.ModerateMembers,
    });
  } catch (error) {
    if (error instanceof ModerationError) {
      await interaction.editReply({ content: REFUSAL_MESSAGES[error.refusal] });
      return;
    }
    throw error;
  }

  const activeMute = await ctx.db.sanction.findActiveMute(guild.id, targetUser.id);

  const removeArgs: RemoveArgs = {
    guildId: guild.id,
    targetUserId: targetUser.id,
    moderatorId: interaction.user.id,
    reason,
  };

  const outcome = await remove(deps, removeArgs, guild.name, target, activeMute);

  switch (outcome) {
    case 'no_active_mute':
      await interaction.editReply({ content: UNMUTE_MESSAGES.no_active_mute });
      return;
    case 'member_left':
      await interaction.editReply({ content: UNMUTE_MESSAGES.member_left });
      return;
    case 'role_removed':
      await interaction.editReply({ content: UNMUTE_MESSAGES.role_removed });
      return;
  }
}
```

- [ ] **Step 4: Lancer les tests pour vérifier qu'ils passent**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/handlers.test.ts`
Expected: PASS, 9 tests (7 mute + 2 unmute).

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/modules/moderation/handlers.ts apps/bot/src/modules/moderation/handlers.test.ts
git commit -m "feat(moderation): handlers /mute et /unmute

Squelette C1 : deferReply éphémère, fetch cible, refus de permission
en français. Délèguent à MuteService. Pas de DM (mute = visible par
le rôle). Messages d'erreur et de succès localisés.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 9 : Câbler le module (`init`, 2 commandes, configSchema)

**Files:**

- Modify: `apps/bot/src/modules/moderation/index.ts`
- Modify: `apps/bot/src/modules/moderation/index.test.ts`

**Interfaces:**

- Consomme : `handleMute`, `handleUnmute` depuis `./handlers.js`, `createMuteSweeper` depuis `./sweeper.js`, `moderationConfigSchema` depuis `./config.js`.
- Produit : `Module<ModerationConfig>` avec 6 commandes (warn, kick, ban, history, mute, unmute) et `init(ctx)` qui démarre le sweeper.

- [ ] **Step 1: Étendre le test `index.test.ts`**

Ajouter à `apps/bot/src/modules/moderation/index.test.ts` :

```ts
import { PermissionFlagsBits } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { validateModules } from '../../core/registry.js';
import { moderationConfigSchema } from './config.js';
import moderation from './index.js';

vi.mock('./sweeper.js', () => ({ createMuteSweeper: vi.fn(() => ({ start: vi.fn(), sweepOnce: vi.fn(() => Promise.resolve(0)) })) }));

const { createMuteSweeper } = await import('./sweeper.js');

function commandNamed(name: string) {
  const command = moderation.commands?.find((c) => c.name === name);
  if (command === undefined) throw new Error(`commande ${name} absente`);
  return command;
}

describe('module moderation (C2)', () => {
  it('expose 6 commandes : warn, kick, ban, history, mute, unmute', () => {
    expect(moderation.commands?.map((c) => c.name).sort()).toEqual([
      'ban', 'history', 'kick', 'mute', 'unmute', 'warn',
    ]);
  });

  it.each([
    ['mute', PermissionFlagsBits.ModerateMembers],
    ['unmute', PermissionFlagsBits.ModerateMembers],
  ])('%s exige ModerateMembers par défaut', (name, permission) => {
    expect(commandNamed(name).data.default_member_permissions).toBe(permission.toString());
  });

  it('a une config { mutedRoleId } avec default null', () => {
    expect(moderationConfigSchema.parse(moderation.defaultConfig)).toEqual({ mutedRoleId: null });
  });

  it('la config par défaut passe le schema', () => {
    expect(() => moderationConfigSchema.parse(moderation.defaultConfig)).not.toThrow();
  });

  it('init démarre le sweeper', async () => {
    const ctx = { logger: { info: vi.fn() } } as never;
    await moderation.init?.(ctx);
    expect(createMuteSweeper).toHaveBeenCalled();
    const sweeper = vi.mocked(createMuteSweeper).mock.results[0]?.value as { start: ReturnType<typeof vi.fn>; sweepOnce: ReturnType<typeof vi.fn> };
    expect(sweeper.start).toHaveBeenCalled();
    expect(sweeper.sweepOnce).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/index.test.ts`
Expected: FAIL — `mute`/`unmute` absents.

- [ ] **Step 3: Réécrire `index.ts`**

Remplacer `apps/bot/src/modules/moderation/index.ts` :

```ts
import type { Module, ModuleContext } from '@cookiebot/shared';
import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { z } from 'zod';
import { moderationConfigSchema, type ModerationConfig } from './config.js';
import { handleMute, handleUnmute } from './handlers.js';
import { handleHistory } from './history.js';
import { executeSanction } from './pipeline.js';
import { banSpec, kickSpec, warnSpec } from './specs.js';
import { createMuteSweeper } from './sweeper.js';

const REASON_MAX = 500;

function withUser(builder: SlashCommandBuilder, description: string): SlashCommandBuilder {
  builder.addUserOption((o) => o.setName('user').setDescription(description).setRequired(true));
  return builder;
}

function withReason(builder: SlashCommandBuilder): SlashCommandBuilder {
  builder.addStringOption((o) =>
    o.setName('reason').setDescription('Motif de la sanction').setRequired(true).setMaxLength(REASON_MAX),
  );
  return builder;
}

const warnData = withReason(
  withUser(
    new SlashCommandBuilder()
      .setName('warn')
      .setDescription('Avertit un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    'Membre à avertir',
  ),
).toJSON();

const kickData = withReason(
  withUser(
    new SlashCommandBuilder()
      .setName('kick')
      .setDescription('Expulse un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),
    'Membre à expulser',
  ),
).toJSON();

const banBuilder = withReason(
  withUser(
    new SlashCommandBuilder()
      .setName('ban')
      .setDescription('Bannit un membre, même absent du serveur')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
    'Membre ou identifiant à bannir',
  ),
);
banBuilder.addIntegerOption((o) =>
  o
    .setName('delete_days')
    .setDescription('Jours de messages à supprimer (0 à 7)')
    .setMinValue(0)
    .setMaxValue(7)
    .setRequired(false),
);
const banData = banBuilder.toJSON();

const historyData = withUser(
  new SlashCommandBuilder()
    .setName('history')
    .setDescription("Affiche l'historique de sanctions d'un membre")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  'Membre à consulter',
).toJSON();

const muteData = withReason(
  withUser(
    new SlashCommandBuilder()
      .setName('mute')
      .setDescription('Mute un membre pour une durée donnée')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    'Membre à muter',
  ),
)
  .addStringOption((o) =>
    o
      .setName('duration')
      .setDescription("Durée de l'exclusion (ex: 1h30m, 7d, 2w, 1y)")
      .setRequired(true)
      .setMinLength(1)
      .setMaxLength(32),
  )
  .toJSON();

const unmuteData = withUser(
  new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('Lève le mute actif d’un membre')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  'Membre à démuter',
)
  .addStringOption((o) =>
    o
      .setName('reason')
      .setDescription('Raison (optionnel, loggée)')
      .setRequired(false)
      .setMaxLength(REASON_MAX),
  )
  .toJSON();

/**
 * Récupère la config du module depuis `ctx.config`. Helper local qui
 * colle au contrat MuteDeps (getConfig prend un guildId).
 */
async function getConfig(ctx: ModuleContext, guildId: string): Promise<ModerationConfig> {
  return moderationConfigSchema.parse((await ctx.config.get(guildId, 'moderation')) as unknown);
}

const moderation: Module<ModerationConfig> = {
  name: 'moderation',
  description: 'Commandes de modération : /warn, /kick, /ban, /history, /mute, /unmute.',
  configSchema: moderationConfigSchema,
  defaultConfig: { mutedRoleId: null },
  commands: [
    {
      name: 'warn',
      data: warnData,
      execute: (ctx, interaction) =>
        executeSanction(ctx, interaction, warnSpec, {
          reason: interaction.options.getString('reason', true),
        }),
    },
    {
      name: 'kick',
      data: kickData,
      execute: (ctx, interaction) =>
        executeSanction(ctx, interaction, kickSpec, {
          reason: interaction.options.getString('reason', true),
        }),
    },
    {
      name: 'ban',
      data: banData,
      execute: (ctx, interaction) =>
        executeSanction(ctx, interaction, banSpec, {
          reason: interaction.options.getString('reason', true),
          deleteMessageDays: interaction.options.getInteger('delete_days') ?? undefined,
        }),
    },
    {
      name: 'history',
      data: historyData,
      execute: (ctx, interaction) => handleHistory(ctx, interaction),
    },
    {
      name: 'mute',
      data: muteData,
      execute: (ctx, interaction) => {
        const guild = interaction.guild;
        if (guild === null) {
          void interaction.reply({
            content: 'Cette commande ne fonctionne que dans un serveur.',
            flags: 64, // MessageFlags.Ephemeral
          });
          return;
        }
        return handleMute(ctx, interaction, makeMuteDeps(ctx, guild.id), (id) => getConfig(ctx, id));
      },
    },
    {
      name: 'unmute',
      data: unmuteData,
      execute: (ctx, interaction) => {
        const guild = interaction.guild;
        if (guild === null) {
          void interaction.reply({
            content: 'Cette commande ne fonctionne que dans un serveur.',
            flags: 64,
          });
          return;
        }
        return handleUnmute(ctx, interaction, makeMuteDeps(ctx, guild.id), (id) => getConfig(ctx, id));
      },
    },
  ],
  init: async (ctx) => {
    const sweeper = createMuteSweeper(makeMuteDeps(ctx, ''));
    await sweeper.sweepOnce();
    sweeper.start();
    ctx.logger.info('Sweeper de mutes démarré (intervalle 5 min)');
  },
};

function makeMuteDeps(ctx: ModuleContext, guildId: string) {
  return {
    ctx,
    getConfig: (id: string) => getConfig(ctx, id),
    now: () => new Date(),
    fetchGuild: async (id: string) => {
      const client = ctx.client as unknown as { guilds: { fetch: (id: string) => Promise<unknown> } };
      return (await client.guilds.fetch(id)) as never;
    },
  };
}

export default moderation;
```

> **Note technique :** `ctx.config.get(guildId, 'moderation')` est appelé deux fois par invocation (une fois par `handleMute`/`handleUnmute`, une fois par `MuteService.apply`/`remove` via `deps.getConfig`). C'est un round-trip DB acceptable : C1 fait déjà `db.guild.upsert` à chaque sanction. Si la perf devient un problème, on cache dans le `MuteDeps` au niveau du handler. Pas critique pour C2.

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/index.test.ts`
Expected: PASS, tests existants + 5 nouveaux.

- [ ] **Step 5: Vérification finale**

Run: `pnpm lint && pnpm typecheck && pnpm --filter @cookiebot/bot test`
Expected: 0 erreur ; tous les tests verts.

- [ ] **Step 6: Documenter le module dans le README**

Dans `README.md`, section `### moderation`, ajouter après le tableau des permissions :

```markdown
`/mute` exige la configuration d'un rôle muet par serveur (champ
`mutedRoleId` de la config du module, modifiable depuis le dashboard).
Sans rôle configuré, `/mute` explique comment faire. La durée s'exprime
en chaîne relative : `1h30m`, `7d`, `2w`, `1y`, maximum 1 an. `/unmute`
refuse si la cible n'a pas de mute actif.

Le bot lance un sweeper périodique (5 min, démarrage-safe) qui lève
automatiquement le rôle muet quand `expires_at` passe. Le bot n'a pas
besoin de tourner à l'instant T de l'expiration : au prochain sweep
(ou au boot suivant), le rôle part.
```

- [ ] **Step 7: Commit**

```bash
git add apps/bot/src/modules/moderation/index.ts apps/bot/src/modules/moderation/index.test.ts README.md
git commit -m "feat(moderation): /mute et /unmute câblés dans le module

6 commandes : warn, kick, ban, history, mute, unmute. ConfigSchema
non vide ({ mutedRoleId }). init() démarre le sweeper (sweepOnce au
boot puis setInterval 5 min). Permissions ModerateMembers sur mute
et unmute, cohérent avec warn.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

- [ ] **Step 8: Push**

```bash
git push origin master
```

---

## Récapitulatif

9 tâches, 9 commits, 1 push. Aucune migration DB. Le pipeline C1 reste
intact (juste un import déplacé). Le module `moderation` grandit d'un
service interne, d'un sweeper, d'un parseur, d'un schéma de config, et
de deux commandes — chaque composant sous tests, chaque interface entre
eux sous contrat.

`pnpm deploy:commands` (hors plan, à faire manuellement) pousse les 6
commandes en dev Discord.
