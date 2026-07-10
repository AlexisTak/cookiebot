# Commandes de modération (C1) — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Livrer les commandes de modération sans état — `/warn`, `/kick`, `/ban`, `/history` — qui ferment la chaîne « modérateur → Discord → base → salon de logs ».

**Architecture:** Un helper de permissions pur dans `apps/bot/src/lib/permissions.ts` (réutilisable par C2 et l'automod), et un module `moderation` bâti sur un **pipeline générique** : `executeSanction(ctx, interaction, spec)` monopolise la séquence defer → fetch → contrôles → DM → action → persistance → réponse. Chaque commande n'apporte qu'une `SanctionSpec` déclarative dont le verbe `apply` ne reçoit **ni `ctx` ni `interaction`** — il lui est donc physiquement impossible de répondre à l'interaction ou d'écrire en base. `/history` est une lecture et ne passe pas par le pipeline.

**Tech Stack:** TypeScript strict ESM, discord.js v14, zod 3, vitest 2, pnpm workspaces.

## Global Constraints

- **Aucun secret en dur**, aucun ID de salon/rôle/seuil en dur.
- **Toujours** vérifier permissions **et** hiérarchie de rôles avant une action de modération.
- **Jamais de `catch` vide.** Toute erreur remonte au logger centralisé (`ctx.logger`).
- **`deferReply()`** dès que le traitement peut dépasser ~2 s (limite Discord : 3 s).
- **DB** : tout accès par `packages/db` via `ctx.db`. Aucun SQL dans `apps/bot`. Un module n'ouvre jamais sa propre connexion.
- **Aucune migration** dans ce plan. Aucun changement dans `packages/db` ni `packages/shared`.
- Imports ESM : extension `.js` obligatoire (`./specs.js`, pas `./specs`).
- Commits conventionnels, en français, terminés par `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.
- Lint : `no-console` est une erreur. Utiliser `ctx.logger`.
- Vérification par tâche : `pnpm --filter @cookiebot/bot test` doit être vert, et `pnpm typecheck` doit passer avant chaque commit.

---

## Structure des fichiers

| Fichier                                       | Responsabilité                                                                               |
| --------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `apps/bot/src/lib/createSanction.ts`          | _(déplacé)_ Publisher sanction — helper, pas un module.                                      |
| `apps/bot/src/lib/permissions.ts`             | `assertCanModerate`, `ModerationError`, `ModerationRefusal`. Pur, sans dépendance au module. |
| `apps/bot/src/modules/moderation/specs.ts`    | `SanctionSpec` + les 3 specs déclaratives (`warnSpec`, `kickSpec`, `banSpec`).               |
| `apps/bot/src/modules/moderation/dm.ts`       | `tryDm` — best-effort, ne lève jamais, rend `boolean`.                                       |
| `apps/bot/src/modules/moderation/pipeline.ts` | `executeSanction` — la séquence, et elle seule.                                              |
| `apps/bot/src/modules/moderation/history.ts`  | `/history` — lecture seule, hors pipeline.                                                   |
| `apps/bot/src/modules/moderation/index.ts`    | Le `Module` : 4 commandes, config vide.                                                      |

---

## Task 1 : Sortir `createSanction` du répertoire des modules

**Pourquoi d'abord :** `loadModules(dir)` importe `<dir>/<sous-dossier>/index.ts` pour **chaque** sous-dossier. `apps/bot/src/modules/sanctions/` n'a pas d'`index.ts` : le bot lève `ERR_MODULE_NOT_FOUND` au boot. Invisible au typecheck (import dynamique) et à la suite de tests actuelle. `createSanction` est un helper, pas un module : sa place est `lib/`.

**Files:**

- Create: `apps/bot/src/lib/createSanction.ts` (contenu déplacé, inchangé)
- Create: `apps/bot/src/lib/createSanction.test.ts` (contenu déplacé, import corrigé)
- Delete: `apps/bot/src/modules/sanctions/createSanction.ts`, `apps/bot/src/modules/sanctions/createSanction.test.ts`, et le dossier `apps/bot/src/modules/sanctions/`
- Test: `apps/bot/src/core/registry.test.ts` (ajout d'un test)

**Interfaces:**

- Consomme : rien.
- Produit : `createSanction(ctx: ModuleContext, input: CreateSanction): Promise<Sanction>`, désormais importable via `../../lib/createSanction.js` depuis un module.

- [ ] **Step 1: Écrire le test qui échoue**

Ajouter à la fin de `apps/bot/src/core/registry.test.ts` (et ajouter les imports `path`, `fileURLToPath`, `loadModules` en tête de fichier) :

```ts
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadModules, validateModules } from './registry.js';

// ... tests existants ...

// `modules/sanctions/` contenait un helper sans `index.ts`. `loadModules`
// traite tout sous-dossier comme un module : le bot ne bootait pas, et rien
// dans la suite ne le disait. Ce test charge le VRAI répertoire.
describe('loadModules sur le répertoire réel', () => {
  it('charge tous les modules de apps/bot/src/modules sans lever', async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const modulesDir = path.join(here, '..', 'modules');
    const modules = await loadModules(modulesDir);
    expect(modules.map((m) => m.name).sort()).toEqual(['mod-logs', 'ping']);
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/core/registry.test.ts`
Expected: FAIL — `Cannot find module .../modules/sanctions/index.ts` (ou `ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Déplacer les fichiers**

```bash
git mv apps/bot/src/modules/sanctions/createSanction.ts apps/bot/src/lib/createSanction.ts
git mv apps/bot/src/modules/sanctions/createSanction.test.ts apps/bot/src/lib/createSanction.test.ts
```

Dans `apps/bot/src/lib/createSanction.test.ts`, l'import du sujet reste `./createSanction.js` : rien à changer. Vérifier néanmoins qu'aucun import relatif du test ne pointe vers `../../` d'un niveau devenu faux (`grep -n "\.\./" apps/bot/src/lib/createSanction.test.ts`).

- [ ] **Step 4: Vérifier qu'aucun autre fichier ne référence l'ancien chemin**

Run: `grep -rn "modules/sanctions" apps/ packages/ --include=*.ts`
Expected: aucune sortie.

- [ ] **Step 5: Lancer les tests**

Run: `pnpm --filter @cookiebot/bot test`
Expected: PASS, y compris le nouveau test de `loadModules`.

- [ ] **Step 6: Typecheck**

Run: `pnpm typecheck`
Expected: exit 0.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "fix(bot): sort createSanction du répertoire des modules

loadModules importe <dir>/index.ts pour chaque sous-dossier. Le dossier
sanctions/ n'en avait pas : le bot levait ERR_MODULE_NOT_FOUND au boot.
createSanction est un helper, pas un module. Un test charge désormais le
vrai répertoire pour que la régression ne repasse pas.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 2 : Le helper de permissions

**Files:**

- Create: `apps/bot/src/lib/permissions.ts`
- Test: `apps/bot/src/lib/permissions.test.ts`

**Interfaces:**

- Consomme : rien (pur, hors types discord.js).
- Produit :
  - `type ModerationRefusal = 'self' | 'bot_self' | 'guild_owner' | 'bot_missing_perm' | 'bot_hierarchy' | 'mod_hierarchy'`
  - `class ModerationError extends Error { readonly refusal: ModerationRefusal }`
  - `function assertCanModerate(args: { guild: Guild; moderator: GuildMember; target: GuildMember | null; permission: bigint }): void`
  - `const REFUSAL_MESSAGES: Record<ModerationRefusal, string>`

- [ ] **Step 1: Écrire le test qui échoue**

Créer `apps/bot/src/lib/permissions.test.ts` :

```ts
import { PermissionFlagsBits } from 'discord.js';
import type { Guild, GuildMember } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { ModerationError, assertCanModerate, REFUSAL_MESSAGES } from './permissions.js';

const BOT_ID = '100000000000000000';
const OWNER_ID = '200000000000000000';
const MOD_ID = '300000000000000000';
const TARGET_ID = '400000000000000000';

/**
 * Fabrique un GuildMember minimal. `position` sert à `comparePositionsTo` :
 * on renvoie la différence des positions, exactement comme discord.js.
 */
function member(id: string, position: number, hasPerm = true): GuildMember {
  return {
    id,
    roles: {
      highest: { id: `role_${id}`, position },
    },
    permissions: {
      has: () => hasPerm,
    },
  } as unknown as GuildMember;
}

function guild(opts: { me: GuildMember | null; ownerId?: string }): Guild {
  return {
    id: '900000000000000000',
    ownerId: opts.ownerId ?? OWNER_ID,
    members: { me: opts.me },
    roles: {
      // discord.js : différence de positions, 0 si égales.
      comparePositions: (a: { position: number }, b: { position: number }) =>
        a.position - b.position,
    },
  } as unknown as Guild;
}

const perm = PermissionFlagsBits.BanMembers;

function refusalOf(fn: () => void): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof ModerationError) return error.refusal;
    throw error;
  }
  throw new Error("assertCanModerate a autorisé alors qu'un refus était attendu");
}

describe('assertCanModerate', () => {
  it('autorise le chemin nominal', () => {
    const bot = member(BOT_ID, 10);
    expect(() =>
      assertCanModerate({
        guild: guild({ me: bot }),
        moderator: member(MOD_ID, 8),
        target: member(TARGET_ID, 5),
        permission: perm,
      }),
    ).not.toThrow();
  });

  it('refuse "self" : le modérateur se vise lui-même', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 8),
          target: member(MOD_ID, 8),
          permission: perm,
        }),
      ),
    ).toBe('self');
  });

  it('refuse "bot_self" : la cible est le bot', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 8),
          target: member(BOT_ID, 10),
          permission: perm,
        }),
      ),
    ).toBe('bot_self');
  });

  it('refuse "guild_owner" : le propriétaire est intouchable', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 8),
          target: member(OWNER_ID, 1),
          permission: perm,
        }),
      ),
    ).toBe('guild_owner');
  });

  // Le propriétaire n'a pas de rôle spécial : sa roles.highest peut être
  // @everyone (position 0). Comparer par position le rendrait bannissable.
  it('refuse le propriétaire même avec roles.highest = @everyone', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 8),
          target: member(OWNER_ID, 0),
          permission: perm,
        }),
      ),
    ).toBe('guild_owner');
  });

  it('refuse "bot_missing_perm" quand le bot n\'a pas la permission', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10, false) }),
          moderator: member(MOD_ID, 8),
          target: member(TARGET_ID, 5),
          permission: perm,
        }),
      ),
    ).toBe('bot_missing_perm');
  });

  // Sans certitude sur ses propres permissions, le bot refuse d'agir.
  it('refuse "bot_missing_perm" quand guild.members.me est null', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: null }),
          moderator: member(MOD_ID, 8),
          target: member(TARGET_ID, 5),
          permission: perm,
        }),
      ),
    ).toBe('bot_missing_perm');
  });

  it('refuse "bot_hierarchy" quand la cible est au-dessus du bot', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 3) }),
          moderator: member(MOD_ID, 8),
          target: member(TARGET_ID, 5),
          permission: perm,
        }),
      ),
    ).toBe('bot_hierarchy');
  });

  it('refuse "mod_hierarchy" quand la cible est au-dessus du modérateur', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 4),
          target: member(TARGET_ID, 6),
          permission: perm,
        }),
      ),
    ).toBe('mod_hierarchy');
  });

  // comparePositions renvoie 0 à position égale : un `>= 0` laisserait un
  // modérateur bannir un pair. La frontière est stricte.
  it('refuse un pair à position égale (frontière > 0, pas >= 0)', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 5),
          target: member(TARGET_ID, 5),
          permission: perm,
        }),
      ),
    ).toBe('mod_hierarchy');
  });

  it('autorise le propriétaire à sanctionner un rôle plus élevé que le sien', () => {
    const owner = member(OWNER_ID, 0);
    expect(() =>
      assertCanModerate({
        guild: guild({ me: member(BOT_ID, 10) }),
        moderator: owner,
        target: member(TARGET_ID, 5),
        permission: perm,
      }),
    ).not.toThrow();
  });

  describe('cible absente (hackban)', () => {
    it('autorise : aucune hiérarchie à comparer', () => {
      expect(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 8),
          target: null,
          permission: perm,
        }),
      ).not.toThrow();
    });
  });

  it('a un message français pour chaque refus', () => {
    const refusals = [
      'self',
      'bot_self',
      'guild_owner',
      'bot_missing_perm',
      'bot_hierarchy',
      'mod_hierarchy',
    ] as const;
    for (const r of refusals) {
      expect(REFUSAL_MESSAGES[r].length).toBeGreaterThan(0);
    }
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/lib/permissions.test.ts`
Expected: FAIL — `Failed to resolve import "./permissions.js"`.

- [ ] **Step 3: Écrire l'implémentation minimale**

Créer `apps/bot/src/lib/permissions.ts` :

```ts
import type { Guild, GuildMember } from 'discord.js';

/**
 * Motifs de refus d'une action de modération.
 *
 * Chaque valeur a un message destiné au modérateur. Aucun ne révèle une
 * information qu'il ne pouvait pas déjà voir dans le client Discord.
 */
export type ModerationRefusal =
  'self' | 'bot_self' | 'guild_owner' | 'bot_missing_perm' | 'bot_hierarchy' | 'mod_hierarchy';

export const REFUSAL_MESSAGES: Record<ModerationRefusal, string> = {
  self: 'Tu ne peux pas te sanctionner toi-même.',
  bot_self: 'Je ne peux pas me sanctionner moi-même.',
  guild_owner: 'Le propriétaire du serveur ne peut pas être sanctionné.',
  bot_missing_perm: "Je n'ai pas la permission Discord nécessaire pour cette action.",
  bot_hierarchy: 'Mon rôle le plus élevé est en dessous de celui de la cible.',
  mod_hierarchy: 'Ton rôle le plus élevé est en dessous de celui de la cible.',
};

/**
 * Lever plutôt que retourner un `Result` : le pipeline attrape en un seul
 * `catch`. Un `Result` obligerait chaque appelant à se souvenir de le tester,
 * et un oubli passerait le contrôle en silence. Ici, un oubli remonte au
 * routeur, qui loggue. Échec bruyant plutôt que muet.
 */
export class ModerationError extends Error {
  constructor(readonly refusal: ModerationRefusal) {
    super(refusal);
    this.name = 'ModerationError';
  }
}

export interface CanModerateArgs {
  guild: Guild;
  moderator: GuildMember;
  /** `null` = la cible n'est pas membre du serveur (hackban). */
  target: GuildMember | null;
  permission: bigint;
}

/**
 * Lève `ModerationError` si l'action est interdite. Ne retourne rien.
 *
 * L'ordre des contrôles est significatif et couvert par les tests.
 */
export function assertCanModerate(args: CanModerateArgs): void {
  const { guild, moderator, target, permission } = args;
  const me = guild.members.me;

  if (target !== null && target.id === moderator.id) {
    throw new ModerationError('self');
  }
  if (target !== null && me !== null && target.id === me.id) {
    throw new ModerationError('bot_self');
  }

  // Sans certitude sur ses propres permissions, le bot refuse d'agir.
  if (me === null || !me.permissions.has(permission)) {
    throw new ModerationError('bot_missing_perm');
  }

  // Cible absente : aucun rôle, aucune hiérarchie à comparer. Seul chemin où
  // les contrôles suivants sont sautés, et il est explicite.
  if (target === null) return;

  // Le propriétaire n'a pas de rôle spécial : sa `roles.highest` peut être
  // @everyone. Le comparer par position le rendrait sanctionnable par
  // n'importe quel modérateur. D'où ce contrôle AVANT toute comparaison.
  if (target.id === guild.ownerId) {
    throw new ModerationError('guild_owner');
  }

  // `comparePositions` renvoie 0 à position égale. Un `>= 0` autoriserait un
  // modérateur à sanctionner un pair. La comparaison est strictement `> 0`.
  if (guild.roles.comparePositions(me.roles.highest, target.roles.highest) <= 0) {
    throw new ModerationError('bot_hierarchy');
  }

  if (moderator.id === guild.ownerId) return;

  if (guild.roles.comparePositions(moderator.roles.highest, target.roles.highest) <= 0) {
    throw new ModerationError('mod_hierarchy');
  }
}
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/lib/permissions.test.ts`
Expected: PASS, 13 tests.

- [ ] **Step 5: Prouver que la frontière `> 0` est bien testée**

Remplacer temporairement `<= 0` par `< 0` dans le contrôle `mod_hierarchy`, relancer le fichier de test.
Expected: le test « refuse un pair à position égale » ÉCHOUE. Restaurer `<= 0`, relancer, tout repasse au vert.

- [ ] **Step 6: Lint + typecheck**

Run: `pnpm lint && pnpm typecheck`
Expected: exit 0.

- [ ] **Step 7: Commit**

```bash
git add apps/bot/src/lib/permissions.ts apps/bot/src/lib/permissions.test.ts
git commit -m "feat(bot): helper assertCanModerate (permissions + hiérarchie)

Vit dans lib/ : C2 (mute) et l'automod en auront besoin. Deux pièges
discord.js sont nommés dans le code — comparePositions rend 0 à position
égale, et le propriétaire du serveur n'a pas de rôle élevé.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 3 : Les specs déclaratives

**Files:**

- Create: `apps/bot/src/modules/moderation/specs.ts`
- Test: `apps/bot/src/modules/moderation/specs.test.ts`

**Interfaces:**

- Consomme : rien.
- Produit :
  - `type StatelessSanctionType = 'warn' | 'kick' | 'ban'`
  - `interface SanctionOptions { deleteMessageDays?: number }`
  - `interface SanctionSpec { type: StatelessSanctionType; permission: bigint; requiresPresentMember: boolean; apply(guild: Guild, userId: string, reason: string, opts: SanctionOptions): Promise<void> }`
  - `const warnSpec: SanctionSpec`, `const kickSpec: SanctionSpec`, `const banSpec: SanctionSpec`

- [ ] **Step 1: Écrire le test qui échoue**

Créer `apps/bot/src/modules/moderation/specs.test.ts` :

```ts
import type { Guild } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { banSpec, kickSpec, warnSpec } from './specs.js';

const USER_ID = '400000000000000000';

function guildWith(overrides: Record<string, unknown>): Guild {
  return overrides as unknown as Guild;
}

describe('specs', () => {
  it('warn.apply ne touche pas à Discord', async () => {
    const kick = vi.fn();
    const banCreate = vi.fn();
    const guild = guildWith({
      members: { fetch: vi.fn().mockResolvedValue({ kick }) },
      bans: { create: banCreate },
    });

    await warnSpec.apply(guild, USER_ID, 'spam', {});

    expect(kick).not.toHaveBeenCalled();
    expect(banCreate).not.toHaveBeenCalled();
    expect(warnSpec.type).toBe('warn');
    expect(warnSpec.requiresPresentMember).toBe(true);
  });

  it('kick.apply appelle member.kick(reason)', async () => {
    const kick = vi.fn().mockResolvedValue(undefined);
    const guild = guildWith({ members: { fetch: vi.fn().mockResolvedValue({ kick }) } });

    await kickSpec.apply(guild, USER_ID, 'raid', {});

    expect(kick).toHaveBeenCalledWith('raid');
    expect(kickSpec.requiresPresentMember).toBe(true);
  });

  it('ban.apply appelle guild.bans.create avec deleteMessageSeconds', async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const guild = guildWith({ bans: { create } });

    await banSpec.apply(guild, USER_ID, 'scam', { deleteMessageDays: 2 });

    expect(create).toHaveBeenCalledWith(USER_ID, {
      reason: 'scam',
      deleteMessageSeconds: 2 * 86_400,
    });
    // Le hackban est le seul cas où la cible peut être absente.
    expect(banSpec.requiresPresentMember).toBe(false);
  });

  it('ban.apply sans delete_days ne supprime aucun message', async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const guild = guildWith({ bans: { create } });

    await banSpec.apply(guild, USER_ID, 'scam', {});

    expect(create).toHaveBeenCalledWith(USER_ID, { reason: 'scam', deleteMessageSeconds: 0 });
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/specs.test.ts`
Expected: FAIL — `Failed to resolve import "./specs.js"`.

- [ ] **Step 3: Écrire l'implémentation minimale**

Créer `apps/bot/src/modules/moderation/specs.ts` :

```ts
import { PermissionFlagsBits, type Guild } from 'discord.js';

/**
 * Les types de sanction sans état. `mute` est exclu volontairement : il faut
 * le défaire plus tard, donc survivre à un redémarrage. C'est le sous-projet C2.
 */
export type StatelessSanctionType = 'warn' | 'kick' | 'ban';

export interface SanctionOptions {
  deleteMessageDays?: number;
}

/**
 * Le verbe d'action d'une commande de modération, et rien d'autre.
 *
 * `apply` ne reçoit ni `ctx` ni `interaction`. Une commande ne peut donc ni
 * répondre à l'interaction, ni écrire en base depuis son verbe d'action : le
 * pipeline garde le monopole de la séquence. La restriction de signature
 * transforme une convention en garantie — l'écart devient inexprimable.
 */
export interface SanctionSpec {
  type: StatelessSanctionType;
  permission: bigint;
  /** `false` pour /ban : un hackban vise un identifiant, pas un membre. */
  requiresPresentMember: boolean;
  /** Applique l'effet Discord. Ne persiste rien, ne répond rien. */
  apply(guild: Guild, userId: string, reason: string, opts: SanctionOptions): Promise<void>;
}

const SECONDS_PER_DAY = 86_400;

export const warnSpec: SanctionSpec = {
  type: 'warn',
  permission: PermissionFlagsBits.ModerateMembers,
  requiresPresentMember: true,
  // L'avertissement EST l'enregistrement : aucun effet Discord.
  apply: () => Promise.resolve(),
};

export const kickSpec: SanctionSpec = {
  type: 'kick',
  permission: PermissionFlagsBits.KickMembers,
  requiresPresentMember: true,
  async apply(guild, userId, reason) {
    const member = await guild.members.fetch(userId);
    await member.kick(reason);
  },
};

export const banSpec: SanctionSpec = {
  type: 'ban',
  permission: PermissionFlagsBits.BanMembers,
  // Hackban : bannir par identifiant quelqu'un qui n'est pas (ou plus) là.
  requiresPresentMember: false,
  async apply(guild, userId, reason, opts) {
    await guild.bans.create(userId, {
      reason,
      deleteMessageSeconds: (opts.deleteMessageDays ?? 0) * SECONDS_PER_DAY,
    });
  },
};
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/specs.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Lint + typecheck**

Run: `pnpm lint && pnpm typecheck`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add apps/bot/src/modules/moderation/specs.ts apps/bot/src/modules/moderation/specs.test.ts
git commit -m "feat(moderation): specs déclaratives warn/kick/ban

apply() ne reçoit ni ctx ni interaction : une commande ne peut
physiquement pas répondre ni écrire en base depuis son verbe d'action.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 4 : `tryDm` — best-effort, ne lève jamais

**Files:**

- Create: `apps/bot/src/modules/moderation/dm.ts`
- Test: `apps/bot/src/modules/moderation/dm.test.ts`

**Interfaces:**

- Consomme : `StatelessSanctionType` de `./specs.js`.
- Produit : `tryDm(args: { client: Client; logger: Logger; userId: string; guildName: string; type: StatelessSanctionType; reason: string }): Promise<boolean>`

- [ ] **Step 1: Écrire le test qui échoue**

Créer `apps/bot/src/modules/moderation/dm.test.ts` :

```ts
import type { Client } from 'discord.js';
import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { tryDm } from './dm.js';

const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() } as unknown as Logger;

function clientWith(send: ReturnType<typeof vi.fn>): Client {
  return { users: { fetch: vi.fn().mockResolvedValue({ send }) } } as unknown as Client;
}

const base = {
  logger,
  userId: '400000000000000000',
  guildName: 'CookieServer',
  type: 'kick' as const,
  reason: 'raid',
};

describe('tryDm', () => {
  it('rend true et envoie un message contenant le motif', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    expect(await tryDm({ ...base, client: clientWith(send) })).toBe(true);
    const content = (send.mock.calls[0]?.[0] as { content: string }).content;
    expect(content).toContain('raid');
    expect(content).toContain('CookieServer');
  });

  // Un DM fermé est le cas courant, pas une erreur : on ne lève pas.
  it('rend false quand le DM est fermé, sans lever', async () => {
    const send = vi.fn().mockRejectedValue(new Error('Cannot send messages to this user'));
    expect(await tryDm({ ...base, client: clientWith(send) })).toBe(false);
  });

  it("rend false quand le fetch de l'utilisateur échoue, sans lever", async () => {
    const client = {
      users: { fetch: vi.fn().mockRejectedValue(new Error('Unknown User')) },
    } as unknown as Client;
    expect(await tryDm({ ...base, client })).toBe(false);
  });

  // Jamais de catch vide : l'échec est tracé.
  it("loggue l'échec", async () => {
    const warn = vi.fn();
    const send = vi.fn().mockRejectedValue(new Error('closed'));
    await tryDm({
      ...base,
      logger: { ...logger, warn } as unknown as Logger,
      client: clientWith(send),
    });
    expect(warn).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/dm.test.ts`
Expected: FAIL — `Failed to resolve import "./dm.js"`.

- [ ] **Step 3: Écrire l'implémentation minimale**

Créer `apps/bot/src/modules/moderation/dm.ts` :

```ts
import type { Client } from 'discord.js';
import type { Logger } from 'pino';
import type { StatelessSanctionType } from './specs.js';

const LABELS: Record<StatelessSanctionType, string> = {
  warn: 'averti',
  kick: 'expulsé',
  ban: 'banni',
};

export interface TryDmArgs {
  client: Client;
  logger: Logger;
  userId: string;
  guildName: string;
  type: StatelessSanctionType;
  reason: string;
}

/**
 * Prévient la personne sanctionnée. Best-effort : ne lève JAMAIS.
 *
 * Appelé AVANT l'action : après un kick ou un ban, le bot et la personne
 * n'ont plus de serveur en commun et le DM échouerait. Contrepartie assumée :
 * si l'action échoue ensuite, la personne a été prévenue à tort. Rare, loggué.
 */
export async function tryDm(args: TryDmArgs): Promise<boolean> {
  const { client, logger, userId, guildName, type, reason } = args;
  try {
    const user = await client.users.fetch(userId);
    await user.send({
      content: `Tu as été **${LABELS[type]}** du serveur **${guildName}**.\nMotif : ${reason}`,
    });
    return true;
  } catch (error) {
    // Un DM fermé est le cas courant, pas une erreur : warn, pas error.
    logger.warn({ error, userId }, 'DM de sanction non délivré');
    return false;
  }
}
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/dm.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Lint + typecheck**

Run: `pnpm lint && pnpm typecheck`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add apps/bot/src/modules/moderation/dm.ts apps/bot/src/modules/moderation/dm.test.ts
git commit -m "feat(moderation): tryDm best-effort avant l'action

Après un kick/ban il n'y a plus de serveur commun : le DM part avant.
Ne lève jamais, loggue toujours.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 5 : Le pipeline

Le cœur du sous-projet, et donc l'essentiel des tests.

**Files:**

- Create: `apps/bot/src/modules/moderation/pipeline.ts`
- Test: `apps/bot/src/modules/moderation/pipeline.test.ts`

**Interfaces:**

- Consomme :
  - `assertCanModerate`, `ModerationError`, `REFUSAL_MESSAGES` de `../../lib/permissions.js`
  - `createSanction` de `../../lib/createSanction.js`
  - `SanctionSpec`, `SanctionOptions` de `./specs.js`
  - `tryDm` de `./dm.js`
- Produit : `executeSanction(ctx: ModuleContext, interaction: ChatInputCommandInteraction, spec: SanctionSpec, opts: SanctionOptions): Promise<void>`

- [ ] **Step 1: Écrire le test qui échoue**

Créer `apps/bot/src/modules/moderation/pipeline.test.ts` :

```ts
import type { ModuleContext } from '@cookiebot/shared';
import { PermissionFlagsBits, type ChatInputCommandInteraction } from 'discord.js';
import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executeSanction } from './pipeline.js';
import type { SanctionSpec } from './specs.js';

vi.mock('../../lib/createSanction.js', () => ({ createSanction: vi.fn() }));
vi.mock('./dm.js', () => ({ tryDm: vi.fn() }));

const { createSanction } = await import('../../lib/createSanction.js');
const { tryDm } = await import('./dm.js');

const GUILD_ID = '900000000000000000';
const MOD_ID = '300000000000000000';
const TARGET_ID = '400000000000000000';
const BOT_ID = '100000000000000000';

const calls: string[] = [];

function member(id: string, position: number) {
  return { id, roles: { highest: { position } }, permissions: { has: () => true } };
}

interface HarnessOpts {
  fetchTarget?: () => Promise<unknown>;
  apply?: SanctionSpec['apply'];
  requiresPresentMember?: boolean;
  upsert?: () => Promise<void>;
  create?: () => Promise<unknown>;
}

function harness(o: HarnessOpts = {}) {
  const bot = member(BOT_ID, 10);
  const guild = {
    id: GUILD_ID,
    name: 'CookieServer',
    ownerId: '200000000000000000',
    members: {
      me: bot,
      fetch: vi.fn(o.fetchTarget ?? (() => Promise.resolve(member(TARGET_ID, 5)))),
    },
    bans: { create: vi.fn() },
    roles: {
      comparePositions: (a: { position: number }, b: { position: number }) =>
        a.position - b.position,
    },
  };

  const interaction = {
    guild,
    guildId: GUILD_ID,
    user: { id: MOD_ID },
    member: member(MOD_ID, 8),
    options: { getUser: () => ({ id: TARGET_ID }) },
    deferReply: vi.fn(() => {
      calls.push('deferReply');
      return Promise.resolve();
    }),
    editReply: vi.fn(() => Promise.resolve()),
    reply: vi.fn(() => Promise.resolve()),
  } as unknown as ChatInputCommandInteraction;

  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() } as unknown as Logger;
  const ctx = {
    client: {},
    logger,
    db: {
      guild: {
        upsert: vi.fn(
          o.upsert ??
            (() => {
              calls.push('upsert');
              return Promise.resolve();
            }),
        ),
      },
    },
  } as unknown as ModuleContext;

  const spec: SanctionSpec = {
    type: 'ban',
    permission: PermissionFlagsBits.BanMembers,
    requiresPresentMember: o.requiresPresentMember ?? false,
    apply: vi.fn(
      o.apply ??
        (() => {
          calls.push('apply');
          return Promise.resolve();
        }),
    ),
  };

  return { ctx, interaction, spec, guild, logger };
}

beforeEach(() => {
  calls.length = 0;
  vi.mocked(tryDm).mockReset();
  vi.mocked(tryDm).mockImplementation(() => {
    calls.push('tryDm');
    return Promise.resolve(true);
  });
  vi.mocked(createSanction).mockReset();
  vi.mocked(createSanction).mockImplementation(() => {
    calls.push('createSanction');
    return Promise.resolve({} as never);
  });
});

const opts = { reason: 'raid' };

describe('executeSanction', () => {
  it('appelle deferReply en premier', async () => {
    const h = harness();
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(calls[0]).toBe('deferReply');
  });

  // Vérifie un ORDRE, pas une présence : après un ban il n'y a plus de
  // serveur commun, le DM doit partir avant.
  it('tente le DM AVANT apply', async () => {
    const h = harness();
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(calls.indexOf('tryDm')).toBeLessThan(calls.indexOf('apply'));
  });

  it("un DM en échec n'empêche pas la sanction", async () => {
    vi.mocked(tryDm).mockResolvedValue(false);
    const h = harness();
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(h.spec.apply).toHaveBeenCalled();
    expect(createSanction).toHaveBeenCalled();
  });

  it('apply en échec → createSanction jamais appelé', async () => {
    const h = harness({ apply: () => Promise.reject(new Error('Missing Permissions')) });
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(createSanction).not.toHaveBeenCalled();
    expect(h.logger.error).toHaveBeenCalled();
  });

  // sanction.guild_id references guild(id) : sans upsert, l'insertion viole la FK.
  it('appelle db.guild.upsert AVANT createSanction', async () => {
    const h = harness();
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(h.ctx.db.guild.upsert).toHaveBeenCalledWith(GUILD_ID, 'CookieServer');
    expect(calls.indexOf('upsert')).toBeLessThan(calls.indexOf('createSanction'));
  });

  it("insertion en échec → action faite, modérateur prévenu, pas d'exception", async () => {
    vi.mocked(createSanction).mockRejectedValue(new Error('FK violation'));
    const h = harness();
    await expect(executeSanction(h.ctx, h.interaction, h.spec, opts)).resolves.toBeUndefined();
    expect(h.spec.apply).toHaveBeenCalled();
    expect(h.logger.error).toHaveBeenCalled();
    const reply = vi.mocked(h.interaction.editReply).mock.calls.at(-1)?.[0] as { content: string };
    expect(reply.content).toContain('non enregistrée');
  });

  it('requiresPresentMember + cible absente → refus, aucune action', async () => {
    const notFound = Object.assign(new Error('Unknown Member'), { code: 10007 });
    const h = harness({
      requiresPresentMember: true,
      fetchTarget: () => Promise.reject(notFound),
    });
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(h.spec.apply).not.toHaveBeenCalled();
    expect(createSanction).not.toHaveBeenCalled();
  });

  it('cible absente + requiresPresentMember=false → hackban autorisé', async () => {
    const notFound = Object.assign(new Error('Unknown Member'), { code: 10007 });
    const h = harness({
      requiresPresentMember: false,
      fetchTarget: () => Promise.reject(notFound),
    });
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(h.spec.apply).toHaveBeenCalled();
  });

  // Un `.catch(() => null)` nu confondrait « absent » et « Discord en panne »,
  // et bannirait sur une panne réseau.
  it('fetch échouant sur un code ≠ 10007 → aucune sanction', async () => {
    const outage = Object.assign(new Error('Service Unavailable'), { code: 0 });
    const h = harness({ fetchTarget: () => Promise.reject(outage) });
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(h.spec.apply).not.toHaveBeenCalled();
    expect(createSanction).not.toHaveBeenCalled();
    expect(h.logger.error).toHaveBeenCalled();
  });

  it('un refus de permission est renvoyé en message français', async () => {
    const h = harness({ requiresPresentMember: true });
    // La cible devient le modérateur lui-même → refus 'self'.
    vi.mocked(h.interaction.options.getUser).mockReturnValue({ id: MOD_ID } as never);
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(h.spec.apply).not.toHaveBeenCalled();
    const reply = vi.mocked(h.interaction.editReply).mock.calls.at(-1)?.[0] as { content: string };
    expect(reply.content).toContain('toi-même');
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/pipeline.test.ts`
Expected: FAIL — `Failed to resolve import "./pipeline.js"`.

- [ ] **Step 3: Écrire l'implémentation minimale**

Créer `apps/bot/src/modules/moderation/pipeline.ts` :

```ts
import { randomUUID } from 'node:crypto';
import type { CreateSanction, ModuleContext } from '@cookiebot/shared';
import {
  MessageFlags,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
} from 'discord.js';
import { createSanction } from '../../lib/createSanction.js';
import { ModerationError, REFUSAL_MESSAGES, assertCanModerate } from '../../lib/permissions.js';
import { tryDm } from './dm.js';
import type { SanctionSpec } from './specs.js';

/** Code d'erreur Discord « Unknown Member ». */
const UNKNOWN_MEMBER = 10_007;

export interface ExecuteOptions {
  reason: string;
  deleteMessageDays?: number;
}

/**
 * Résout la cible, ou `null` si elle n'est pas membre du serveur.
 *
 * On ne rattrape QUE `10007`. Un `.catch(() => null)` nu confondrait
 * « absent du serveur » et « Discord est en panne » : le bot bannirait
 * par identifiant sur une panne réseau.
 */
async function fetchTarget(guild: Guild, userId: string): Promise<GuildMember | null> {
  try {
    return await guild.members.fetch(userId);
  } catch (error) {
    if ((error as { code?: unknown }).code === UNKNOWN_MEMBER) return null;
    throw error;
  }
}

function buildInput(
  spec: SanctionSpec,
  ids: { guildId: string; userId: string; moderatorId: string },
  opts: ExecuteOptions,
): CreateSanction {
  const base = { id: randomUUID(), ...ids, reason: opts.reason };
  if (spec.type === 'ban') {
    return { ...base, type: 'ban', deleteMessageDays: opts.deleteMessageDays };
  }
  return { ...base, type: spec.type };
}

/**
 * La séquence d'une sanction, et elle seule.
 *
 * Chaque commande fournit une `SanctionSpec` ; le pipeline garde le monopole
 * de l'ordre et de la politique d'échec. Les écrire ici plutôt que dans chaque
 * commande est le seul moyen qu'elles ne divergent pas.
 *
 * Ordre action → persistance : aucune transaction ne couvre à la fois
 * PostgreSQL et l'API Discord. Enregistrer d'abord puis échouer le ban
 * laisserait une sanction fantôme dans /history, déjà publiée par mod-logs
 * sur Redis. Bannir d'abord puis échouer l'insertion laisse un membre banni
 * sans trace — loggué, signalé. On préfère la seconde : /history ne ment
 * jamais par excès.
 */
export async function executeSanction(
  ctx: ModuleContext,
  interaction: ChatInputCommandInteraction,
  spec: SanctionSpec,
  opts: ExecuteOptions,
): Promise<void> {
  const guild = interaction.guild;
  if (guild === null) {
    await interaction.reply({
      content: 'Cette commande ne fonctionne que dans un serveur.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Fetch + DM + action + insertion dépassent les 3 s de Discord. Éphémère :
  // la réponse ne concerne que le modérateur, mod-logs assure la trace publique.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser('user', true);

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

  if (spec.requiresPresentMember && target === null) {
    await interaction.editReply({ content: "Cette personne n'est pas membre du serveur." });
    return;
  }

  const moderator = await guild.members.fetch(interaction.user.id);

  try {
    assertCanModerate({ guild, moderator, target, permission: spec.permission });
  } catch (error) {
    if (error instanceof ModerationError) {
      await interaction.editReply({ content: REFUSAL_MESSAGES[error.refusal] });
      return;
    }
    throw error;
  }

  // Avant l'action : après un kick/ban il n'y a plus de serveur commun.
  const dmDelivered = await tryDm({
    client: ctx.client,
    logger: ctx.logger,
    userId: targetUser.id,
    guildName: guild.name,
    type: spec.type,
    reason: opts.reason,
  });

  try {
    await spec.apply(guild, targetUser.id, opts.reason, {
      deleteMessageDays: opts.deleteMessageDays,
    });
  } catch (error) {
    ctx.logger.error({ error, type: spec.type, userId: targetUser.id }, 'Action Discord en échec');
    await interaction.editReply({
      content: "L'action a échoué côté Discord. Rien n'a été enregistré.",
    });
    return;
  }

  const verb = { warn: 'averti', kick: 'expulsé', ban: 'banni' }[spec.type];
  const notes: string[] = [];
  if (!dmDelivered) notes.push("la personne n'a pas pu être prévenue en DM");

  try {
    // `sanction.guild_id references guild(id)` : sans cet upsert, l'insertion
    // viole la contrainte de clé étrangère sur un serveur jamais vu.
    await ctx.db.guild.upsert(guild.id, guild.name);
    await createSanction(
      ctx,
      buildInput(
        spec,
        {
          guildId: guild.id,
          userId: targetUser.id,
          moderatorId: interaction.user.id,
        },
        opts,
      ),
    );
  } catch (error) {
    ctx.logger.error(
      { error, type: spec.type, userId: targetUser.id },
      'Sanction appliquée mais non enregistrée',
    );
    await interaction.editReply({
      content: `<@${targetUser.id}> a été ${verb}, mais la sanction n'a pas pu être **enregistrée**. Signale-le à un administrateur.`,
    });
    return;
  }

  const suffix = notes.length > 0 ? ` (${notes.join(', ')})` : '';
  await interaction.editReply({ content: `<@${targetUser.id}> a été ${verb}.${suffix}` });
}
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/pipeline.test.ts`
Expected: PASS, 10 tests.

- [ ] **Step 5: Prouver que le test d'ordre DM/apply mord vraiment**

Déplacer temporairement l'appel à `tryDm` après le bloc `spec.apply`, relancer.
Expected: le test « tente le DM AVANT apply » ÉCHOUE. Restaurer l'ordre, tout repasse au vert.

- [ ] **Step 6: Prouver que le test d'upsert mord vraiment**

Commenter temporairement la ligne `await ctx.db.guild.upsert(...)`, relancer.
Expected: le test « appelle db.guild.upsert AVANT createSanction » ÉCHOUE. Restaurer.

- [ ] **Step 7: Lint + typecheck**

Run: `pnpm lint && pnpm typecheck`
Expected: exit 0.

- [ ] **Step 8: Commit**

```bash
git add apps/bot/src/modules/moderation/pipeline.ts apps/bot/src/modules/moderation/pipeline.test.ts
git commit -m "feat(moderation): pipeline executeSanction

Séquence unique : defer, fetch (10007 seul rattrapé), contrôles, DM,
action, upsert guild, persistance, réponse. La politique d'échec vit dans
le pipeline pour qu'elle ne puisse pas diverger d'une commande à l'autre.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 6 : `/history` — lecture seule

**Files:**

- Create: `apps/bot/src/modules/moderation/history.ts`
- Test: `apps/bot/src/modules/moderation/history.test.ts`

**Interfaces:**

- Consomme : `ctx.db.sanction.listByUser(guildId, userId, limit)`.
- Produit :
  - `buildHistoryEmbed(userId: string, sanctions: Sanction[]): EmbedBuilder`
  - `handleHistory(ctx: ModuleContext, interaction: ChatInputCommandInteraction): Promise<void>`

`/history` ne passe pas par le pipeline : c'est une lecture, sans cible à sanctionner ni hiérarchie à vérifier. L'y forcer tordrait le contrat.

- [ ] **Step 1: Écrire le test qui échoue**

Créer `apps/bot/src/modules/moderation/history.test.ts` :

```ts
import type { Sanction } from '@cookiebot/shared';
import { describe, expect, it } from 'vitest';
import { buildHistoryEmbed } from './history.js';

const USER_ID = '400000000000000000';
const MOD_ID = '300000000000000000';

const warn: Sanction = {
  id: 'snc_1',
  guildId: '900000000000000000',
  userId: USER_ID,
  moderatorId: MOD_ID,
  type: 'warn',
  reason: 'spam',
  durationSeconds: null,
  deleteMessageDays: null,
  createdAt: new Date('2026-07-01T12:00:00.000Z'),
  expiresAt: null,
};

describe('buildHistoryEmbed', () => {
  it('dit « aucune sanction » sur une liste vide', () => {
    const embed = buildHistoryEmbed(USER_ID, []).toJSON();
    expect(embed.description).toContain('Aucune sanction');
    expect(embed.fields ?? []).toHaveLength(0);
  });

  it('liste une sanction avec son type, sa date et son modérateur', () => {
    const embed = buildHistoryEmbed(USER_ID, [warn]).toJSON();
    const field = embed.fields?.[0];
    expect(field?.name).toContain('avertissement');
    expect(field?.value).toContain(`<@${MOD_ID}>`);
    expect(field?.value).toContain('spam');
  });

  // Discord refuse un embed au-delà de 25 fields ; le motif est borné à 500
  // caractères par le zod, mais un field d'embed ne dépasse pas 1024.
  it('tronque un motif très long', () => {
    const long = { ...warn, reason: 'x'.repeat(500) };
    const embed = buildHistoryEmbed(USER_ID, [long]).toJSON();
    expect(embed.fields?.[0]?.value.length ?? 0).toBeLessThan(1024);
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/history.test.ts`
Expected: FAIL — `Failed to resolve import "./history.js"`.

- [ ] **Step 3: Écrire l'implémentation minimale**

Créer `apps/bot/src/modules/moderation/history.ts` :

```ts
import type { ModuleContext, Sanction, SanctionType } from '@cookiebot/shared';
import { EmbedBuilder, MessageFlags, type ChatInputCommandInteraction } from 'discord.js';

const HISTORY_LIMIT = 10;
const REASON_MAX = 200;
const COLOR_GRAY = 0x99aab5;

const TYPE_LABELS: Record<SanctionType, string> = {
  warn: 'avertissement',
  mute: 'mute',
  kick: 'expulsion',
  ban: 'bannissement',
};

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function buildHistoryEmbed(userId: string, sanctions: Sanction[]): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle('Historique de modération')
    .setColor(COLOR_GRAY)
    .setFooter({ text: userId })
    .setTimestamp(new Date());

  if (sanctions.length === 0) {
    return embed.setDescription(`Aucune sanction pour <@${userId}>.`);
  }

  return embed
    .setDescription(`${sanctions.length} dernière(s) sanction(s) de <@${userId}>.`)
    .addFields(
      sanctions.map((s) => ({
        name: `${TYPE_LABELS[s.type]} — <t:${Math.floor(s.createdAt.getTime() / 1000)}:d>`,
        value: `Par <@${s.moderatorId}> — ${truncate(s.reason, REASON_MAX)}`,
      })),
    );
}

/**
 * `/history` ne passe pas par le pipeline : c'est une lecture. Pas de cible à
 * sanctionner, pas de hiérarchie à comparer, rien à défaire.
 */
export async function handleHistory(
  ctx: ModuleContext,
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (interaction.guildId === null) {
    await interaction.reply({
      content: 'Cette commande ne fonctionne que dans un serveur.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // La requête base peut dépasser les 3 s si Supabase sort de veille.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const user = interaction.options.getUser('user', true);
  const sanctions = await ctx.db.sanction.listByUser(interaction.guildId, user.id, HISTORY_LIMIT);

  await interaction.editReply({ embeds: [buildHistoryEmbed(user.id, sanctions)] });
}
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/history.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Lint + typecheck**

Run: `pnpm lint && pnpm typecheck`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add apps/bot/src/modules/moderation/history.ts apps/bot/src/modules/moderation/history.test.ts
git commit -m "feat(moderation): /history, lecture seule hors pipeline

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Task 7 : Le module et ses 4 commandes

**Files:**

- Create: `apps/bot/src/modules/moderation/index.ts`
- Test: `apps/bot/src/modules/moderation/index.test.ts`
- Modify: `README.md` (section modules)

**Interfaces:**

- Consomme : `executeSanction` (`./pipeline.js`), `handleHistory` (`./history.js`), `warnSpec`/`kickSpec`/`banSpec` (`./specs.js`).
- Produit : `export default moderation: Module<Record<string, never>>`.

Les permissions passent toutes par `setDefaultMemberPermissions` : Discord cache la commande aux non-habilités **et** refuse l'appel côté serveur. Ni config, ni table, ni ID en dur. Le module n'a donc **aucune** config.

- [ ] **Step 1: Écrire le test qui échoue**

Créer `apps/bot/src/modules/moderation/index.test.ts` :

```ts
import { PermissionFlagsBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { validateModules } from '../../core/registry.js';
import moderation from './index.js';

function commandNamed(name: string) {
  const command = moderation.commands?.find((c) => c.name === name);
  if (command === undefined) throw new Error(`commande ${name} absente`);
  return command;
}

describe('module moderation', () => {
  it('passe la validation du registre', () => {
    expect(validateModules([moderation])).toHaveLength(1);
  });

  it('expose warn, kick, ban, history', () => {
    expect(moderation.commands?.map((c) => c.name).sort()).toEqual([
      'ban',
      'history',
      'kick',
      'warn',
    ]);
  });

  it("n'a aucune config", () => {
    expect(moderation.defaultConfig).toEqual({});
  });

  // Discord cache la commande aux non-habilités ET refuse l'appel côté serveur.
  it.each([
    ['warn', PermissionFlagsBits.ModerateMembers],
    ['kick', PermissionFlagsBits.KickMembers],
    ['ban', PermissionFlagsBits.BanMembers],
    ['history', PermissionFlagsBits.ModerateMembers],
  ])('%s exige la bonne permission par défaut', (name, permission) => {
    expect(commandNamed(name).data.default_member_permissions).toBe(permission.toString());
  });

  it('reason est obligatoire sur warn, kick et ban', () => {
    for (const name of ['warn', 'kick', 'ban']) {
      const reason = commandNamed(name).data.options?.find((o) => o.name === 'reason');
      expect(reason?.required).toBe(true);
    }
  });

  // Plafond de l'API Discord, déjà encodé dans createSanctionSchema.
  it('delete_days est borné 0..7 sur ban', () => {
    const option = commandNamed('ban').data.options?.find((o) => o.name === 'delete_days') as
      { min_value?: number; max_value?: number; required?: boolean } | undefined;
    expect(option?.min_value).toBe(0);
    expect(option?.max_value).toBe(7);
    expect(option?.required ?? false).toBe(false);
  });
});
```

- [ ] **Step 2: Lancer le test pour vérifier qu'il échoue**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/index.test.ts`
Expected: FAIL — `Failed to resolve import "./index.js"`.

- [ ] **Step 3: Écrire l'implémentation minimale**

Créer `apps/bot/src/modules/moderation/index.ts` :

```ts
import type { Module } from '@cookiebot/shared';
import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { z } from 'zod';
import { handleHistory } from './history.js';
import { executeSanction } from './pipeline.js';
import { banSpec, kickSpec, warnSpec } from './specs.js';

/**
 * Le module n'a AUCUNE config : les permissions viennent de Discord
 * (`setDefaultMemberPermissions`), et le salon de logs appartient à mod-logs.
 * Un module ne lit jamais la config d'un autre.
 */
const configSchema = z.object({});
type ModerationConfig = z.infer<typeof configSchema>;

/** Un motif est obligatoire : un log de modération sans motif ne vaut rien. */
function reasonOption(builder: SlashCommandBuilder): SlashCommandBuilder {
  builder.addStringOption((o) =>
    o.setName('reason').setDescription('Motif de la sanction').setRequired(true).setMaxLength(500),
  );
  return builder;
}

function userOption(builder: SlashCommandBuilder, description: string): SlashCommandBuilder {
  builder.addUserOption((o) => o.setName('user').setDescription(description).setRequired(true));
  return builder;
}

const warnData = reasonOption(
  userOption(
    new SlashCommandBuilder()
      .setName('warn')
      .setDescription('Avertit un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    'Membre à avertir',
  ),
).toJSON();

const kickData = reasonOption(
  userOption(
    new SlashCommandBuilder()
      .setName('kick')
      .setDescription('Expulse un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),
    'Membre à expulser',
  ),
).toJSON();

const banBuilder = reasonOption(
  userOption(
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

const historyData = userOption(
  new SlashCommandBuilder()
    .setName('history')
    .setDescription("Affiche l'historique de sanctions d'un membre")
    // L'historique des sanctions d'un membre n'est pas public.
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  'Membre à consulter',
).toJSON();

const moderation: Module<ModerationConfig> = {
  name: 'moderation',
  description: 'Commandes de modération sans état : /warn, /kick, /ban, /history.',
  configSchema,
  defaultConfig: {},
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
  ],
};

export default moderation;
```

- [ ] **Step 4: Lancer le test pour vérifier qu'il passe**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/index.test.ts`
Expected: PASS, 9 tests (`it.each` en compte 4).

- [ ] **Step 5: Mettre à jour le test de `loadModules` de la Task 1**

Dans `apps/bot/src/core/registry.test.ts`, le module `moderation` existe maintenant :

```ts
expect(modules.map((m) => m.name).sort()).toEqual(['mod-logs', 'moderation', 'ping']);
```

- [ ] **Step 6: Lancer toute la suite**

Run: `pnpm --filter @cookiebot/bot test`
Expected: PASS. Le nouveau total doit être 74 + 10 (permissions, `it.each` compris) + 4 (specs) + 4 (dm) + 10 (pipeline) + 3 (history) + 9 (index) + 1 (loadModules) = **115 tests bot**.

Si le compte diffère, ne pas ajuster le chiffre : trouver le test manquant.

- [ ] **Step 7: Documenter le module dans le README**

Dans `README.md`, section modules, ajouter une ligne au tableau :

```markdown
| `moderation` | `/warn`, `/kick`, `/ban` (hackban possible), `/history`. Permissions Discord natives, aucune config. |
```

Puis, sous la section `mod-logs`, ajouter :

```markdown
### moderation

Commandes sans état. Le pipeline `executeSanction` applique l'effet Discord
**avant** d'enregistrer en base : aucune transaction ne couvre à la fois
PostgreSQL et l'API Discord, et on préfère une sanction absente de
`/history` à une sanction fantôme qui n'a jamais eu lieu. Un échec
d'enregistrement est loggué et signalé au modérateur.

Le mute est **hors périmètre** (sous-projet C2) : il faut le défaire plus tard,
donc survivre à un redémarrage.
```

- [ ] **Step 8: Vérification finale**

Run: `pnpm lint && pnpm typecheck && pnpm test`
Expected: exit 0 sur les trois, 3 packages typecheckés, aucune régression sur `shared` (42) ni `db` (12).

- [ ] **Step 9: Déployer les commandes en dev et vérifier**

Run: `pnpm deploy:commands`
Expected: les 4 nouvelles commandes apparaissent. Vérifier ensuite dans Discord que `/ban` est **invisible** pour un membre sans la permission « Bannir des membres ».

- [ ] **Step 10: Commit**

```bash
git add apps/bot/src/modules/moderation/index.ts apps/bot/src/modules/moderation/index.test.ts apps/bot/src/core/registry.test.ts README.md
git commit -m "feat(moderation): module et 4 slash commands

setDefaultMemberPermissions plutôt qu'une table de rôles : Discord cache
la commande aux non-habilités et refuse l'appel côté serveur. Le module
n'a donc aucune config.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Limites documentées (à ne pas « corriger » par inadvertance)

- Un `/ban` sur un utilisateur absent ne vérifie **aucune** hiérarchie : par construction il n'y en a pas. Un modérateur peut donc bannir par identifiant quelqu'un qui, s'il était présent, serait au-dessus de lui. Discord se comporte de même. **Accepté.**
- Une sanction peut manquer à l'historique si l'insertion échoue après l'action Discord. Loggué et signalé, jamais silencieux. Une file de réessai persistante est hors périmètre (worker + idempotence).
- Le DM part avant l'action : si l'action échoue ensuite, la personne a été prévenue à tort. Rare, loggué.
- `/history` liste les 10 dernières sanctions, sans pagination.
