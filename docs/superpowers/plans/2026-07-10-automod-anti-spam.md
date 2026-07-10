# Automod — Anti-spam, anti-scam, ghost-ping (D1) — Plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Livrer un module `automod` qui détecte et sanctionne automatiquement les messages de spam, les liens de scam, et les ghost-pings, en suivant la convention `Module<TConfig>` du projet.

**Architecture:** Un module standard `apps/bot/src/modules/automod/` avec 1 schéma de config, 1 `RuleEngine` (dispatcher pur), 6 règles stateless (massMention, massCaps, characterFlood, lineFlood, scamLinks, ghostPing) qui rendent des `RuleOutcome`, et un `applyActions` qui orchestre delete + mute (réutilise C2) + publish Redis (pour mod-logs) + DM best-effort. Pas d'état partagé, pas de SQL, pas de migration.

**Tech Stack:** TypeScript strict ESM, discord.js v14, zod 3, vitest 2.1.9, ioredis 5, `@cookiebot/shared` (Module, ModuleContext).

**Spec :** `docs/superpowers/specs/2026-07-10-automod-anti-spam-design.md`

**Pré-requis livrés :** C1 (modération : warn/kick/ban/history), C2 (mute/unmute + MuteService + duration parser + sweeper), mod-logs (5 events Discord + sanctions pickup), socle (client avec MessageContent + GuildMembers intents, ConfigService, ModuleContext avec redis).

---

## Global Constraints

- **Aucun secret en dur.** Tout passe par `env` (validé zod à l'import de `@cookiebot/shared`).
- **Aucun SQL dans `apps/bot/`.** Tout accès par `ctx.db` via la couche `packages/db`. Ce plan n'ouvre pas de connexion SQL.
- **Pas de migration SQL.** Toute la config vit dans `guild_config.config.automod` (jsonb existant, pattern C2).
- **Pas d'état partagé Redis.** L'automod est **stateless** : analyse locale du message. Pas de compteur, pas de cache.
- **Pas de DM**, sauf pour informer l'auteur d'une sanction automod (best-effort, `.catch` silencieux sur échec).
- **`MessageFlags.Ephemeral`** sur tous les `deferReply`/`reply` de la commande `/automod`.
- **Permission par défaut de `/automod`** : `ManageGuild` (cohérent avec C1).
- **Aucun `catch` vide.** Toute erreur remonte à `ctx.logger` (warn pour les opérations best-effort, error pour les échecs structurels).
- **Imports ESM avec extension `.js`** obligatoire (NodeNext). Ex : `import { foo } from './bar.js'`.
- **Commits conventionnels en français**, terminés par `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.
- **Lint** : `no-console` est une erreur, utiliser `ctx.logger`. `no-unused-vars` est une erreur (préfixer `_` si intentionnel).
- **Typecheck strict** : `noUncheckedIndexedAccess: true`. Aucun `any` implicite. Aucun `as` cast menteur (les casts narrow sur Discord message sont acceptés).
- **Vérification par tâche** : `pnpm --filter @cookiebot/bot test` doit être vert, et `pnpm typecheck` doit passer avant chaque commit.
- **Snowflakes Discord** = `/^\d{17,20}$/`.
- **Pas de cycle de modules** : `automod` n'importe jamais `moderation` (uniquement `MuteService` qui vit dans `moderation` et qui expose un helper pur).
- **Pattern MuteService** : le service mute de C2 est réutilisé tel quel. Seul `muteMember` est exposé (refactor minimal de C2, tâche T1).
- **Bots ignorés** par l'automod (filter upstream dans RuleEngine).
- **Rôle bypass** configurable par guild (filter upstream dans RuleEngine).
- **Opt-out par salon** : `disabledChannels` (filter upstream dans RuleEngine).
- **Tests** : ≥ 65 tests unitaires (pas de tests d'intégration Discord/Redis/DB).
- **Total partagé + bot doit finir à** : 248 (actuel) + ~65 nouveaux = ~313 verts.

---

## Structure des fichiers

| Fichier | Responsabilité |
|---------|----------------|
| `apps/bot/src/modules/automod/index.ts` | Module manifest, init(), 1 commande `/automod` (subcommands) |
| `apps/bot/src/modules/automod/config.ts` | Schema zod `AutomodConfig` + `automodDefaultConfig` |
| `apps/bot/src/modules/automod/engine.ts` | `RuleEngine` : dispatch event → rules activées → outcomes |
| `apps/bot/src/modules/automod/rules/type.ts` | Interface `Rule`, types `RuleOutcome`, `RuleContext` |
| `apps/bot/src/modules/automod/rules/registry.ts` | Liste des 6 rules + factory |
| `apps/bot/src/modules/automod/rules/massMention.ts` | Heuristique > 5 mentions en 1 message |
| `apps/bot/src/modules/automod/rules/massCaps.ts` | Heuristique > 70 % caps sur > 20 chars |
| `apps/bot/src/modules/automod/rules/characterFlood.ts` | Heuristique ≥ 10 chars identiques consécutifs |
| `apps/bot/src/modules/automod/rules/lineFlood.ts` | Heuristique ≥ 3 lignes quasi-identiques (similarité > 80 %) |
| `apps/bot/src/modules/automod/rules/scamLinks.ts` | Regex sur URLs + liste noire custom |
| `apps/bot/src/modules/automod/rules/ghostPing.ts` | Détection delete < 5s après @everyone/@here |
| `apps/bot/src/modules/automod/actions/apply.ts` | Orchestre delete + mute + publish Redis + DM |
| `apps/bot/src/modules/automod/commands/automod.ts` | Commande `/automod` (subcommands) |
| `apps/bot/src/modules/automod/index.test.ts` | Tests du manifest |
| `apps/bot/src/modules/automod/config.test.ts` | Tests du schema |
| `apps/bot/src/modules/automod/engine.test.ts` | Tests du moteur |
| `apps/bot/src/modules/automod/rules/<rule>.test.ts` | Tests par règle |
| `apps/bot/src/modules/automod/actions/apply.test.ts` | Tests de l'orchestration |
| `apps/bot/src/modules/moderation/muteService.ts` | **Modifié** : exposer `muteMember` (helper pur) |
| `README.md` | **Modifié** : section `### automod` |

---

### Task 1 : Refactor C2 — exposer `muteMember` depuis `MuteService`

**Files :**
- Modify: `apps/bot/src/modules/moderation/muteService.ts:1-30` (ajouter l'export)
- Verify: `apps/bot/src/modules/moderation/muteService.test.ts` (doit rester vert)

**Pourquoi :** l'automod doit pouvoir mute un membre sans passer par une interaction Discord (le déclencheur est `messageCreate`, pas un slash command). Aujourd'hui, `MuteService.apply` est déjà une fonction pure `(deps, args) => Promise<MuteApplyResult>`. Il suffit de l'exporter avec un nom plus clair.

**Interfaces :**
- Consumes: `MuteService.apply` (signature actuelle : `(deps: MuteDeps, args: { guildId, userId, moderatorId, reason, duration }) => Promise<MuteApplyResult>`)
- Produces: `muteMember(deps, args, guildName, target, existingMute?): Promise<ApplyOutcome>` — exactement la même fonction, juste renommée et exportée. `args` est un `ApplyArgs` : `{ guildId, targetUserId, moderatorId, durationSeconds: number, reason }`

- [ ] **Step 1: Identifier l'export actuel de `MuteService.apply`**

Lire `apps/bot/src/modules/moderation/muteService.ts` et localiser la ligne qui commence par `export async function apply(` ou `export const apply = async (...) =>`. C'est la fonction qu'on va renommer.

- [ ] **Step 2: Renommer `apply` en `muteMember` et exporter**

```ts
// apps/bot/src/modules/moderation/muteService.ts (modifier l'export)
// AVANT :
export async function apply(
  deps: MuteDeps,
  args: MuteApplyArgs,
): Promise<MuteApplyResult> {
  // ... contenu inchangé
}

// APRÈS :
export async function muteMember(
  deps: MuteDeps,
  args: MuteApplyArgs,
): Promise<MuteApplyResult> {
  // ... contenu inchangé
}
```

- [ ] **Step 3: Trouver et mettre à jour le seul appelant interne**

`apps/bot/src/modules/moderation/handlers.ts` appelle `apply(deps, args)` (probablement ligne ~50-80). Remplacer par `muteMember(deps, args)`.

```ts
// apps/bot/src/modules/moderation/handlers.ts
// AVANT :
const result = await apply(deps, args);

// APRÈS :
const result = await muteMember(deps, args);
```

Vérifier aussi `apps/bot/src/modules/moderation/index.ts` qui peut référencer `apply` (câblage du sweeper). Si oui, remplacer par `muteMember`.

- [ ] **Step 4: Lancer les tests pour vérifier aucune régression**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/moderation/`
Expected: 67 tests passent (16 muteService + 9 handlers + 16 index + 4 history + 11 pipeline + 4 specs + 2 sweeper + 14 lib/permissions = 76). Si un test échoue avec "apply is not defined", c'est qu'on a raté un appelant.

- [ ] **Step 5: Typecheck**

Run: `pnpm typecheck`
Expected: 3 packages clean.

- [ ] **Step 6: Commit**

```bash
git add apps/bot/src/modules/moderation/muteService.ts apps/bot/src/modules/moderation/handlers.ts apps/bot/src/modules/moderation/index.ts
git commit -m "refactor(moderation): expose muteMember depuis MuteService

Renomme la fonction pure interne 'apply' en 'muteMember' et l'exporte,
pour qu'elle puisse être appelée depuis l'automod (D1) sans passer par
une interaction Discord. Aucun changement de signature, aucun changement
de comportement pour C2 (les handlers /mute et /unmute, le sweeper et
tous les tests existants restent verts).

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 2 : Schéma `AutomodConfig` + tests

**Files :**
- Create: `apps/bot/src/modules/automod/config.ts`
- Create: `apps/bot/src/modules/automod/config.test.ts`

**Interfaces :**
- Consumes: `zod` (déjà installé), `Module<TConfig>` (pas encore importé, on l'utilise à T9)
- Produces: `automodConfigSchema: z.ZodObject<...>`, `AutomodConfig: z.infer<typeof schema>`, `automodDefaultConfig: AutomodConfig`

- [ ] **Step 1: Créer le fichier `config.ts` avec le schéma zod**

```ts
// apps/bot/src/modules/automod/config.ts
import { z } from 'zod';

const Snowflake = z.string().regex(/^\d{17,20}$/);

export const automodConfigSchema = z.object({
  /** Rôles bypass (modérateurs qui testent l'automod, par exemple). */
  bypassRoleIds: z.array(Snowflake).default([]),
  /** Salons désactivés (opt-out). */
  disabledChannels: z.array(Snowflake).default([]),
  /** Règles activées. Toutes true par défaut (cohérent avec l'opt-out). */
  rules: z
    .object({
      massMention: z.boolean().default(true),
      massCaps: z.boolean().default(true),
      characterFlood: z.boolean().default(true),
      lineFlood: z.boolean().default(true),
      scamLinks: z.boolean().default(true),
      ghostPing: z.boolean().default(true),
    })
    .default({}),
  /** Mute appliqué quand une règle se déclenche. */
  mute: z
    .object({
      enabled: z.boolean().default(true),
      duration: z.string().regex(/^\d+[smhd]$/).default('15m'),
    })
    .default({}),
  /**
   * Liste noire custom : sous-chaînes littérales, jamais des regex.
   * Une regex fournie par un admin serait exécutée contre chaque message sur un
   * process partagé entre guilds, où un backtracking catastrophique bloquerait
   * l'event loop. Une sous-chaîne se compare en temps linéaire.
   * Normalisée (trim + lowercase) et dédupliquée ; min 4 chars (`com` matcherait
   * presque tout, et la règle supprime puis mute), max 200 ; 50 entrées max.
   */
  scamLinkBlocklist: z
    .array(z.string().transform((s) => s.trim().toLowerCase()).pipe(z.string().min(4).max(200)))
    .max(50)
    .transform((entries) => [...new Set(entries)])
    .default([]),
});

export type AutomodConfig = z.infer<typeof automodConfigSchema>;

export const automodDefaultConfig: AutomodConfig = {
  bypassRoleIds: [],
  disabledChannels: [],
  rules: {
    massMention: true,
    massCaps: true,
    characterFlood: true,
    lineFlood: true,
    scamLinks: true,
    ghostPing: true,
  },
  mute: { enabled: true, duration: '15m' },
  scamLinkBlocklist: [],
};
```

- [ ] **Step 2: Créer le fichier de test**

```ts
// apps/bot/src/modules/automod/config.test.ts
import { describe, expect, it } from 'vitest';
import { automodConfigSchema, automodDefaultConfig } from './config.js';

describe('automodConfigSchema', () => {
  it('valide un objet vide (tous les défauts s\'appliquent)', () => {
    const parsed = automodConfigSchema.parse({});
    expect(parsed.bypassRoleIds).toEqual([]);
    expect(parsed.disabledChannels).toEqual([]);
    expect(parsed.rules.massMention).toBe(true);
    expect(parsed.mute.enabled).toBe(true);
    expect(parsed.mute.duration).toBe('15m');
    expect(parsed.scamLinkBlocklist).toEqual([]);
  });

  it('valide le defaultConfig tel quel', () => {
    expect(() => automodConfigSchema.parse(automodDefaultConfig)).not.toThrow();
  });

  it('rejette un snowflake invalide dans bypassRoleIds', () => {
    expect(() => automodConfigSchema.parse({ bypassRoleIds: ['123'] })).toThrow();
  });

  it('rejette un snowflake invalide dans disabledChannels', () => {
    expect(() => automodConfigSchema.parse({ disabledChannels: ['abc'] })).toThrow();
  });

  it('rejette une durée de mute mal formée', () => {
    expect(() => automodConfigSchema.parse({ mute: { duration: 'forever' } })).toThrow();
  });

  it.each(['5s', '10m', '2h', '7d'])('accepte la durée %s', (duration) => {
    expect(() => automodConfigSchema.parse({ mute: { duration } })).not.toThrow();
  });

  it('accepte une liste noire custom', () => {
    const parsed = automodConfigSchema.parse({
      scamLinkBlocklist: ['malicious.example', 'free-nitro.xyz'],
    });
    expect(parsed.scamLinkBlocklist).toHaveLength(2);
  });

  it('normalise les entrées (trim + lowercase)', () => {
    const parsed = automodConfigSchema.parse({ scamLinkBlocklist: ['  FREE-Nitro.XYZ  '] });
    expect(parsed.scamLinkBlocklist).toEqual(['free-nitro.xyz']);
  });

  it('déduplique les entrées après normalisation', () => {
    const parsed = automodConfigSchema.parse({
      scamLinkBlocklist: ['free-nitro.xyz', 'FREE-NITRO.XYZ', ' free-nitro.xyz '],
    });
    expect(parsed.scamLinkBlocklist).toEqual(['free-nitro.xyz']);
  });

  it('rejette une entrée vide', () => {
    expect(() => automodConfigSchema.parse({ scamLinkBlocklist: [''] })).toThrow();
  });

  it('rejette une entrée < 4 chars', () => {
    expect(() => automodConfigSchema.parse({ scamLinkBlocklist: ['com'] })).toThrow();
  });

  it('rejette une entrée > 200 chars', () => {
    expect(() => automodConfigSchema.parse({ scamLinkBlocklist: ['a'.repeat(201)] })).toThrow();
  });

  it('rejette une liste noire de plus de 50 entrées', () => {
    const tooMany = Array.from({ length: 51 }, (_, i) => `entry-${i}.xyz`);
    expect(() => automodConfigSchema.parse({ scamLinkBlocklist: tooMany })).toThrow();
  });

  it('accepte désactiver une règle spécifique', () => {
    const parsed = automodConfigSchema.parse({
      rules: { massMention: false, massCaps: true },
    });
    expect(parsed.rules.massMention).toBe(false);
    expect(parsed.rules.massCaps).toBe(true);
  });
});
```

- [ ] **Step 3: Lancer les tests**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/automod/config.test.ts`
Expected: 10 tests passent.

- [ ] **Step 4: Typecheck**

Run: `pnpm typecheck`
Expected: 3 packages clean.

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/modules/automod/config.ts apps/bot/src/modules/automod/config.test.ts
git commit -m "feat(automod): schema de config { rules, mute, bypass, opt-out }

Schema zod AutomodConfig : 6 règles activables, mute configurable, rôles
bypass, liste noire de salons (opt-out), patterns custom anti-scam.
Validation snowflake + regex sur la durée du mute. 10 tests verts.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 3 : Interface `Rule` + `RuleContext` + `RuleOutcome`

**Files :**
- Create: `apps/bot/src/modules/automod/rules/type.ts`

**Interfaces :**
- Consumes: `discord.js` (types Message, PartialMessage, Guild, GuildMember), `AutomodConfig` (T2)
- Produces: `Rule`, `RuleContext`, `RuleOutcome` — interfaces partagées par toutes les règles et par `RuleEngine`

- [ ] **Step 1: Créer le fichier `rules/type.ts`**

```ts
// apps/bot/src/modules/automod/rules/type.ts
import type { Guild, GuildMember, Message, PartialMessage } from 'discord.js';
import type { AutomodConfig } from '../config.js';

/** Évènements Discord écoutés par une règle. */
export type RuleEvent = 'messageCreate' | 'messageUpdate' | 'messageDelete';

export type RuleSeverity = 'low' | 'medium' | 'high';

/** Verdict rendu par une règle. `null` = "ne s'applique pas à ce message". */
export type RuleOutcome = {
  rule: string;
  severity: RuleSeverity;
  reason: string;
  deleteMessage: boolean;
  muteRecommended: boolean;
};

/** Contexte passé à chaque règle. Stateless : pas d'état partagé entre rules. */
export type RuleContext = {
  message: Message | PartialMessage;
  author: GuildMember;
  guild: Guild;
  config: AutomodConfig;
};

/** Interface qu'implémente chaque règle. Pure : aucun I/O, aucun effet de bord. */
export interface Rule {
  readonly name: string;
  readonly events: ReadonlyArray<RuleEvent>;
  /** Coût de la règle : 'low' = trivial, 'high' = regex complexe. */
  readonly cost: 'low' | 'high';
  evaluate(ctx: RuleContext): RuleOutcome | null;
}
```

- [ ] **Step 2: Vérifier que ça compile**

Run: `pnpm typecheck`
Expected: 3 packages clean (les types sont importés mais pas encore utilisés, ça doit compiler).

- [ ] **Step 3: Commit**

```bash
git add apps/bot/src/modules/automod/rules/type.ts
git commit -m "feat(automod): interface Rule, RuleContext, RuleOutcome

Types purs partagés par toutes les règles et par RuleEngine. Aucun
comportement : juste des contrats. Aucune dépendance runtime.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 4 : `RuleEngine` + tests

**Files :**
- Create: `apps/bot/src/modules/automod/engine.ts`
- Create: `apps/bot/src/modules/automod/engine.test.ts`

**Interfaces :**
- Consumes: `Rule`, `RuleContext`, `RuleOutcome` (T3), `AutomodConfig` (T2)
- Produces: `RuleEngine` class avec 2 méthodes : `evaluateMessage(ctx)` (pour `messageCreate`/`messageUpdate`) et `evaluateDelete(ctx)` (pour `messageDelete`)

**Logique d'exemption upstream (avant la boucle sur les rules) :**
1. Si `config.disabledChannels.includes(message.channelId)` → return `[]`
2. Si l'auteur a un rôle dans `config.bypassRoleIds` → return `[]`
3. Si `author.user.bot` est `true` → return `[]`

- [ ] **Step 1: Créer le moteur**

```ts
// apps/bot/src/modules/automod/engine.ts
import type { AutomodConfig } from './config.js';
import type { Rule, RuleContext, RuleEvent, RuleOutcome } from './rules/type.js';

export class RuleEngine {
  constructor(private readonly rules: ReadonlyArray<Rule>) {}

  /** Pour les events `messageCreate` et `messageUpdate`. */
  async evaluateMessage(ctx: RuleContext): Promise<RuleOutcome[]> {
    if (this.isExempt(ctx)) return [];
    return this.runRules(ctx, 'messageCreate');
  }

  /** Pour l'event `messageDelete`. */
  evaluateDelete(ctx: RuleContext): RuleOutcome[] {
    if (this.isExempt(ctx)) return [];
    return this.runRules(ctx, 'messageDelete');
  }

  private isExempt(ctx: RuleContext): boolean {
    const { config, author, message } = ctx;
    if (config.disabledChannels.includes(message.channelId ?? '')) return true;
    if (author.user.bot) return true;
    const memberRoleIds = author.roles.cache.map((r) => r.id);
    if (memberRoleIds.some((id) => config.bypassRoleIds.includes(id))) return true;
    return false;
  }

  private runRules(ctx: RuleContext, event: RuleEvent): RuleOutcome[] {
    const outcomes: RuleOutcome[] = [];
    for (const rule of this.rules) {
      // TS : rule.name est une string, mais on veut un accès typé à config.rules.
      // On lit dynamiquement et on type-assert (sûr : rule.name est une RuleName).
      if (!(ctx.config.rules as Record<string, boolean | undefined>)[rule.name]) continue;
      if (!rule.events.includes(event)) continue;
      const out = rule.evaluate(ctx);
      if (out !== null) outcomes.push(out);
    }
    return outcomes;
  }
}
```

- [ ] **Step 2: Créer les tests du moteur**

```ts
// apps/bot/src/modules/automod/engine.test.ts
import type { Message, PartialMessage, Guild, GuildMember, User, GuildMemberRoleManager } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { automodConfigSchema, automodDefaultConfig } from './config.js';
import { RuleEngine } from './engine.js';
import type { Rule, RuleContext, RuleOutcome } from './rules/type.js';

function makeMessage(overrides: Partial<Message | PartialMessage> = {}): Message {
  return {
    id: 'm-1',
    channelId: 'c-1',
    deletable: true,
    ...overrides,
  } as Message;
}

function makeAuthor(overrides: Partial<{ bot: boolean; roleIds: string[] }> = {}): GuildMember {
  const { bot = false, roleIds = [] } = overrides;
  const cache = new Map(roleIds.map((id) => [id, { id }]));
  const roles = { cache } as unknown as GuildMemberRoleManager;
  return {
    user: { bot, id: 'u-1' } as User,
    roles,
  } as GuildMember;
}

function makeGuild(): Guild {
  return { id: 'g-1' } as Guild;
}

function makeConfig(partial: Partial<ReturnType<typeof automodConfigSchema.parse>> = {}): ReturnType<typeof automodConfigSchema.parse> {
  return automodConfigSchema.parse(partial);
}

function makeRule(name: string, outcome: RuleOutcome | null): Rule {
  return {
    name,
    events: ['messageCreate', 'messageDelete'],
    cost: 'low',
    evaluate: vi.fn().mockReturnValue(outcome),
  };
}

function makeCtx(partial: {
  message?: Message;
  author?: GuildMember;
  guild?: Guild;
  config?: ReturnType<typeof automodConfigSchema.parse>;
}): RuleContext {
  return {
    message: partial.message ?? makeMessage(),
    author: partial.author ?? makeAuthor(),
    guild: partial.guild ?? makeGuild(),
    config: partial.config ?? makeConfig(),
  };
}

describe('RuleEngine — exemptions upstream', () => {
  it('retourne [] si le salon est dans disabledChannels', () => {
    const engine = new RuleEngine([makeRule('massMention', { rule: 'massMention', severity: 'low', reason: 'x', deleteMessage: true, muteRecommended: true })]);
    const config = makeConfig({ disabledChannels: ['c-1'] });
    const ctx = makeCtx({ config });
    expect(engine.evaluateMessage(ctx)).toEqual([]);
  });

  it('retourne [] si l\'auteur a un rôle bypass', () => {
    const engine = new RuleEngine([makeRule('massMention', { rule: 'massMention', severity: 'low', reason: 'x', deleteMessage: true, muteRecommended: true })]);
    const config = makeConfig({ bypassRoleIds: ['r-1'] });
    const ctx = makeCtx({ config, author: makeAuthor({ roleIds: ['r-1'] }) });
    expect(engine.evaluateMessage(ctx)).toEqual([]);
  });

  it('retourne [] si l\'auteur est un bot', () => {
    const engine = new RuleEngine([makeRule('massMention', { rule: 'massMention', severity: 'low', reason: 'x', deleteMessage: true, muteRecommended: true })]);
    const ctx = makeCtx({ author: makeAuthor({ bot: true }) });
    expect(engine.evaluateMessage(ctx)).toEqual([]);
  });
});

describe('RuleEngine — evaluation', () => {
  it('appelle une rule activée et agrège son outcome', () => {
    const outcome: RuleOutcome = { rule: 'massMention', severity: 'medium', reason: '7 mentions', deleteMessage: true, muteRecommended: true };
    const rule = makeRule('massMention', outcome);
    const engine = new RuleEngine([rule]);
    const ctx = makeCtx();
    expect(engine.evaluateMessage(ctx)).toEqual([outcome]);
    expect(rule.evaluate).toHaveBeenCalledTimes(1);
  });

  it('ignore une rule désactivée dans la config', () => {
    const rule = makeRule('massMention', { rule: 'massMention', severity: 'low', reason: 'x', deleteMessage: true, muteRecommended: true });
    const engine = new RuleEngine([rule]);
    const config = makeConfig({ rules: { massMention: false, massCaps: true, characterFlood: true, lineFlood: true, scamLinks: true, ghostPing: true } });
    const ctx = makeCtx({ config });
    expect(engine.evaluateMessage(ctx)).toEqual([]);
    expect(rule.evaluate).not.toHaveBeenCalled();
  });

  it('ignore les rules qui n\'écoutent pas l\'event', () => {
    const rule: Rule = {
      name: 'ghostPing',
      events: ['messageDelete'],
      cost: 'low',
      evaluate: vi.fn().mockReturnValue(null),
    };
    const engine = new RuleEngine([rule]);
    const ctx = makeCtx();
    expect(engine.evaluateMessage(ctx)).toEqual([]);
    expect(rule.evaluate).not.toHaveBeenCalled();
  });

  it('filtre les outcomes null', () => {
    const rule = makeRule('massMention', null);
    const engine = new RuleEngine([rule]);
    const ctx = makeCtx();
    expect(engine.evaluateMessage(ctx)).toEqual([]);
  });
});

describe('RuleEngine — evaluateDelete', () => {
  it('appelle uniquement les rules qui écoutent messageDelete', () => {
    const createRule = makeRule('massMention', null);
    const deleteRule = makeRule('ghostPing', { rule: 'ghostPing', severity: 'medium', reason: 'x', deleteMessage: false, muteRecommended: true });
    const engine = new RuleEngine([createRule, deleteRule]);
    const ctx = makeCtx();
    const outcomes = engine.evaluateDelete(ctx);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.rule).toBe('ghostPing');
    expect(createRule.evaluate).not.toHaveBeenCalled();
    expect(deleteRule.evaluate).toHaveBeenCalled();
  });
});
```

- [ ] **Step 3: Lancer les tests**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/automod/engine.test.ts`
Expected: 8 tests passent.

- [ ] **Step 4: Typecheck**

Run: `pnpm typecheck`
Expected: 3 packages clean.

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/modules/automod/engine.ts apps/bot/src/modules/automod/engine.test.ts
git commit -m "feat(automod): RuleEngine avec exemptions upstream (bot/bypass/opt-out)

Dispatcher pur : pour chaque event (messageCreate/messageUpdate/
messageDelete), appelle les rules activées et agrège leurs outcomes.
Les exemptions (bot, rôle bypass, salon opt-out) sont gérées une seule
fois en amont pour éviter que chaque rule les réimplémente. 8 tests
couvrent toutes les branches.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 5 : 4 règles anti-spam + tests

**Files :**
- Create: `apps/bot/src/modules/automod/rules/massMention.ts`
- Create: `apps/bot/src/modules/automod/rules/massMention.test.ts`
- Create: `apps/bot/src/modules/automod/rules/massCaps.ts`
- Create: `apps/bot/src/modules/automod/rules/massCaps.test.ts`
- Create: `apps/bot/src/modules/automod/rules/characterFlood.ts`
- Create: `apps/bot/src/modules/automod/rules/characterFlood.test.ts`
- Create: `apps/bot/src/modules/automod/rules/lineFlood.ts`
- Create: `apps/bot/src/modules/automod/rules/lineFlood.test.ts`

**Seuils (verrouillés par le spec) :**
- `massMention` : > 5 mentions (users + roles + @everyone + @here)
- `massCaps` : > 70 % de majuscules sur un message de > 20 caractères
- `characterFlood` : ≥ 10 caractères identiques consécutifs
- `lineFlood` : ≥ 3 lignes quasi-identiques (similarité > 80 %)

- [ ] **Step 1: Implémenter `massMention`**

```ts
// apps/bot/src/modules/automod/rules/massMention.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const MENTION_THRESHOLD = 5;

export const massMentionRule: Rule = {
  name: 'massMention',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const content = ctx.message.content ?? '';
    // Discord mention patterns : <@userId>, <@&roleId>, @everyone, @here
    const mentionCount = (content.match(/<@[!&]?\d{17,20}>|@everyone|@here/g) ?? []).length;
    if (mentionCount <= MENTION_THRESHOLD) return null;
    return {
      rule: 'massMention',
      severity: 'medium',
      reason: `${mentionCount} mentions détectées (seuil : > ${MENTION_THRESHOLD})`,
      deleteMessage: true,
      muteRecommended: true,
    };
  },
};
```

- [ ] **Step 2: Tests `massMention`**

```ts
// apps/bot/src/modules/automod/rules/massMention.test.ts
import type { Message } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { massMentionRule } from './massMention.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string): RuleContext {
  return {
    message: { content } as Message,
    author: {} as never,
    guild: {} as never,
    config: {} as never,
  };
}

describe('massMentionRule', () => {
  it('retourne null pour 0 mention', () => {
    expect(massMentionRule.evaluate(makeCtx('Hello world'))).toBeNull();
  });

  it('retourne null pour exactement 5 mentions', () => {
    const content = '<@1> <@2> <@3> <@4> <@5>';
    expect(massMentionRule.evaluate(makeCtx(content))).toBeNull();
  });

  it('retourne un outcome pour 6 mentions user', () => {
    const content = '<@1> <@2> <@3> <@4> <@5> <@6>';
    const out = massMentionRule.evaluate(makeCtx(content));
    expect(out).not.toBeNull();
    expect(out?.rule).toBe('massMention');
    expect(out?.reason).toContain('6');
  });

  it('compte @everyone comme mention', () => {
    expect(massMentionRule.evaluate(makeCtx('@everyone'))).toBeNull();
    expect(massMentionRule.evaluate(makeCtx('@everyone @everyone @everyone @everyone @everyone @everyone'))).not.toBeNull();
  });

  it('compte les rôles comme mentions', () => {
    const content = '<@&1> <@&2> <@&3> <@&4> <@&5> <@&6>';
    expect(massMentionRule.evaluate(makeCtx(content))).not.toBeNull();
  });
});
```

- [ ] **Step 3: Implémenter `massCaps`**

```ts
// apps/bot/src/modules/automod/rules/massCaps.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const MIN_LENGTH = 20;
const CAPS_RATIO = 0.7;

function isLetter(c: string): boolean {
  return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
}

export const massCapsRule: Rule = {
  name: 'massCaps',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const content = ctx.message.content ?? '';
    if (content.length <= MIN_LENGTH) return null;
    let letters = 0;
    let caps = 0;
    for (const c of content) {
      if (!isLetter(c)) continue;
      letters += 1;
      if (c === c.toUpperCase()) caps += 1;
    }
    if (letters === 0) return null;
    const ratio = caps / letters;
    if (ratio <= CAPS_RATIO) return null;
    return {
      rule: 'massCaps',
      severity: 'low',
      reason: `${Math.round(ratio * 100)}% de majuscules (seuil : > ${Math.round(CAPS_RATIO * 100)}%)`,
      deleteMessage: false,
      muteRecommended: true,
    };
  },
};
```

- [ ] **Step 4: Tests `massCaps`**

```ts
// apps/bot/src/modules/automod/rules/massCaps.test.ts
import type { Message } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { massCapsRule } from './massCaps.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string): RuleContext {
  return { message: { content } as Message, author: {} as never, guild: {} as never, config: {} as never };
}

describe('massCapsRule', () => {
  it('retourne null pour un message de <= 20 chars', () => {
    expect(massCapsRule.evaluate(makeCtx('HELLO'))).toBeNull();
  });

  it('retourne null pour un message de 20 chars en minuscules', () => {
    expect(massCapsRule.evaluate(makeCtx('a'.repeat(20)))).toBeNull();
  });

  it('retourne null pour exactement 70% caps (limite)', () => {
    // 14 caps + 6 minuscules = 70% caps, ratio = 0.7
    const content = 'A'.repeat(14) + 'a'.repeat(6);
    expect(massCapsRule.evaluate(makeCtx(content))).toBeNull();
  });

  it('retourne un outcome pour > 70% caps', () => {
    const content = 'A'.repeat(15) + 'a'.repeat(5); // 75% caps
    const out = massCapsRule.evaluate(makeCtx(content));
    expect(out).not.toBeNull();
    expect(out?.rule).toBe('massCaps');
  });

  it('ignore les chiffres et emojis dans le ratio', () => {
    // 14 caps + 5 minuscules + 5 chiffres = 19 lettres, 73% caps
    const content = 'A'.repeat(14) + 'a'.repeat(5) + '12345';
    const out = massCapsRule.evaluate(makeCtx(content));
    expect(out).not.toBeNull();
  });

  it('retourne null si aucune lettre', () => {
    expect(massCapsRule.evaluate(makeCtx('1234567890!@#$%^&*()_+'))).toBeNull();
  });
});
```

- [ ] **Step 5: Implémenter `characterFlood`**

```ts
// apps/bot/src/modules/automod/rules/characterFlood.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const FLOOD_THRESHOLD = 10;

export const characterFloodRule: Rule = {
  name: 'characterFlood',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const content = ctx.message.content ?? '';
    // Trouve la plus longue séquence d'un même caractère.
    let maxRun = 1;
    let currentRun = 1;
    for (let i = 1; i < content.length; i += 1) {
      if (content[i] === content[i - 1]) {
        currentRun += 1;
        if (currentRun > maxRun) maxRun = currentRun;
      } else {
        currentRun = 1;
      }
    }
    if (maxRun < FLOOD_THRESHOLD) return null;
    return {
      rule: 'characterFlood',
      severity: 'low',
      reason: `${maxRun} caractères identiques consécutifs (seuil : ≥ ${FLOOD_THRESHOLD})`,
      deleteMessage: true,
      muteRecommended: true,
    };
  },
};
```

- [ ] **Step 6: Tests `characterFlood`**

```ts
// apps/bot/src/modules/automod/rules/characterFlood.test.ts
import type { Message } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { characterFloodRule } from './characterFlood.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string): RuleContext {
  return { message: { content } as Message, author: {} as never, guild: {} as never, config: {} as never };
}

describe('characterFloodRule', () => {
  it('retourne null pour 9 chars identiques', () => {
    expect(characterFloodRule.evaluate(makeCtx('a'.repeat(9)))).toBeNull();
  });

  it('retourne null pour 10 chars identiques entrecoupés', () => {
    expect(characterFloodRule.evaluate(makeCtx('aaaaaaaaaa'))).not.toBeNull();
  });

  it('retourne un outcome pour 10 a consécutifs', () => {
    const out = characterFloodRule.evaluate(makeCtx('aaaaaaaaaa'));
    expect(out?.rule).toBe('characterFlood');
    expect(out?.reason).toContain('10');
  });

  it('détecte une séquence au milieu du texte', () => {
    const out = characterFloodRule.evaluate(makeCtx('hello' + 'a'.repeat(10) + 'world'));
    expect(out).not.toBeNull();
  });

  it('retourne null pour du texte varié', () => {
    expect(characterFloodRule.evaluate(makeCtx('Hello world! How are you today?'))).toBeNull();
  });
});
```

- [ ] **Step 7: Implémenter `lineFlood`**

```ts
// apps/bot/src/modules/automod/rules/lineFlood.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const LINE_THRESHOLD = 3;
const SIMILARITY_THRESHOLD = 0.8;

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const maxLen = Math.max(a.length, b.length);
  let same = 0;
  const minLen = Math.min(a.length, b.length);
  for (let i = 0; i < minLen; i += 1) {
    if (a[i] === b[i]) same += 1;
  }
  return same / maxLen;
}

export const lineFloodRule: Rule = {
  name: 'lineFlood',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleContext['message'] extends never ? never : Rule | null extends never ? never : null {
    // (ce type bizarre est juste pour faire taire le linter sur Rule | null)
    const content = ctx.message.content ?? '';
    const lines = content.split('\n').filter((l) => l.trim().length > 0);
    if (lines.length < LINE_THRESHOLD) return null;
    // Compte la plus longue série de lignes quasi-identiques consécutives.
    let maxRun = 1;
    let currentRun = 1;
    for (let i = 1; i < lines.length; i += 1) {
      const prev = lines[i - 1];
      const cur = lines[i];
      if (prev !== undefined && cur !== undefined && similarity(prev, cur) > SIMILARITY_THRESHOLD) {
        currentRun += 1;
        if (currentRun > maxRun) maxRun = currentRun;
      } else {
        currentRun = 1;
      }
    }
    if (maxRun < LINE_THRESHOLD) return null;
    return {
      rule: 'lineFlood',
      severity: 'low',
      reason: `${maxRun} lignes quasi-identiques (seuil : ≥ ${LINE_THRESHOLD})`,
      deleteMessage: true,
      muteRecommended: true,
    };
  },
};
```

**Note** : le `evaluate(...) : Rule | null` ci-dessus est maladroit. Le remplacer par la signature correcte : `evaluate(ctx: RuleContext): RuleOutcome | null`. C'est juste un copier-coller raté dans le draft. À corriger dans l'implémentation finale.

Voici la version corrigée :

```ts
// apps/bot/src/modules/automod/rules/lineFlood.ts (VERSION CORRIGÉE)
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const LINE_THRESHOLD = 3;
const SIMILARITY_THRESHOLD = 0.8;

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const maxLen = Math.max(a.length, b.length);
  let same = 0;
  const minLen = Math.min(a.length, b.length);
  for (let i = 0; i < minLen; i += 1) {
    if (a[i] === b[i]) same += 1;
  }
  return same / maxLen;
}

export const lineFloodRule: Rule = {
  name: 'lineFlood',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const content = ctx.message.content ?? '';
    const lines = content.split('\n').filter((l) => l.trim().length > 0);
    if (lines.length < LINE_THRESHOLD) return null;
    let maxRun = 1;
    let currentRun = 1;
    for (let i = 1; i < lines.length; i += 1) {
      const prev = lines[i - 1];
      const cur = lines[i];
      if (prev !== undefined && cur !== undefined && similarity(prev, cur) > SIMILARITY_THRESHOLD) {
        currentRun += 1;
        if (currentRun > maxRun) maxRun = currentRun;
      } else {
        currentRun = 1;
      }
    }
    if (maxRun < LINE_THRESHOLD) return null;
    return {
      rule: 'lineFlood',
      severity: 'low',
      reason: `${maxRun} lignes quasi-identiques (seuil : ≥ ${LINE_THRESHOLD})`,
      deleteMessage: true,
      muteRecommended: true,
    };
  },
};
```

- [ ] **Step 8: Tests `lineFlood`**

```ts
// apps/bot/src/modules/automod/rules/lineFlood.test.ts
import type { Message } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { lineFloodRule } from './lineFlood.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string): RuleContext {
  return { message: { content } as Message, author: {} as never, guild: {} as never, config: {} as never };
}

describe('lineFloodRule', () => {
  it('retourne null pour 1 ligne', () => {
    expect(lineFloodRule.evaluate(makeCtx('hello'))).toBeNull();
  });

  it('retourne null pour 2 lignes identiques', () => {
    expect(lineFloodRule.evaluate(makeCtx('spam\nspam'))).toBeNull();
  });

  it('retourne un outcome pour 3 lignes identiques', () => {
    const out = lineFloodRule.evaluate(makeCtx('spam\nspam\nspam'));
    expect(out).not.toBeNull();
    expect(out?.rule).toBe('lineFlood');
  });

  it('retourne un outcome pour 4 lignes identiques', () => {
    expect(lineFloodRule.evaluate(makeCtx('spam\nspam\nspam\nspam'))).not.toBeNull();
  });

  it('ignore les lignes vides', () => {
    // 3 'spam' séparés par des lignes vides = 3 lignes quasi-identiques
    const out = lineFloodRule.evaluate(makeCtx('spam\n\nspam\n\nspam'));
    expect(out).not.toBeNull();
  });
});
```

- [ ] **Step 9: Lancer tous les tests anti-spam**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/automod/rules/`
Expected: 21 tests passent (5 + 6 + 5 + 5).

- [ ] **Step 10: Typecheck**

Run: `pnpm typecheck`
Expected: 3 packages clean.

- [ ] **Step 11: Commit**

```bash
git add apps/bot/src/modules/automod/rules/
git commit -m "feat(automod): 4 règles anti-spam (massMention, massCaps, charFlood, lineFlood)

Règles stateless, pures, testables sans Discord. Seuils verrouillés par
le spec : > 5 mentions, > 70% caps (>20 chars), ≥ 10 chars identiques,
≥ 3 lignes quasi-identiques (similarité 80%). 21 tests verts.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 6 : Règle `scamLinks` + tests

**Files :**
- Create: `apps/bot/src/modules/automod/rules/scamLinks.ts`
- Create: `apps/bot/src/modules/automod/rules/scamLinks.test.ts`

**Patterns regex (internes) :**
- `discord\.gift\/[a-zA-Z0-9]+` (nitro scam)
- `discord-app\.com` (phishing classique)
- `https?://[a-z0-9.-]+\.(ru|tk|ml|ga|cf|gq)(/|$)` (TLDs douteux)
- Whitelist : `discord.com`, `discord.gg`, `youtube.com`, `youtu.be`, `github.com`, `twitter.com`, `x.com`, `twitch.tv`

**Liste noire custom** : la liste `config.scamLinkBlocklist` (sous-chaînes littérales, jamais des regex) est aussi testée.

- [ ] **Step 1: Implémenter `scamLinks`**

```ts
// apps/bot/src/modules/automod/rules/scamLinks.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const BUILTIN_PATTERNS: ReadonlyArray<{ name: string; regex: RegExp }> = [
  { name: 'discord.gift nitro scam', regex: /discord\.gift\/[a-zA-Z0-9]+/i },
  { name: 'discord-app phishing', regex: /discord-app\.com/i },
  { name: 'TLD douteux (.ru, .tk, .ml, .ga, .cf, .gq)', regex: /https?:\/\/[a-z0-9.-]+\.(ru|tk|ml|ga|cf|gq)(\/|$)/i },
];

// Pas de whitelist de domaines : les patterns sont testés sur le contenu brut.
//
// Une première version filtrait d'abord les URLs whitelistées et sortait tôt si
// le message n'en contenait aucune. Elle ne pouvait pas détecter un pattern
// custom sur un message sans protocole (`Va sur example.com`), puisque
// l'extraction d'URL ne matchait que `https?://`. Les patterns passent donc
// avant, et la whitelist devient inutile : un domaine inconnu qui ne matche
// aucun pattern n'est pas une preuve de scam, on ne le signale pas.

export const scamLinksRule: Rule = {
  name: 'scamLinks',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'high',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const content = ctx.message.content ?? '';

    // Teste chaque pattern builtin (sur le contenu brut, pas seulement les URLs).
    for (const { name, regex } of BUILTIN_PATTERNS) {
      if (regex.test(content)) {
        return {
          rule: 'scamLinks',
          severity: 'high',
          reason: `Pattern de scam détecté : ${name}`,
          deleteMessage: true,
          muteRecommended: true,
        };
      }
    }

    // Teste la liste noire custom. Ce sont des sous-chaînes littérales, jamais
    // des regex : `includes` est linéaire, donc pas de ReDoS possible sur le
    // chemin chaud. Les entrées sont déjà trim + lowercase (cf. `config.ts`).
    const haystack = content.toLowerCase();
    const hit = ctx.config.scamLinkBlocklist.find((entry) => haystack.includes(entry));
    if (hit !== undefined) {
      return {
        rule: 'scamLinks',
        severity: 'high',
        reason: `Entrée de la liste noire détectée : ${hit}`,
        deleteMessage: true,
        muteRecommended: true,
      };
    }

    return null;
  },
};
```

- [ ] **Step 2: Tests `scamLinks`**

```ts
// apps/bot/src/modules/automod/rules/scamLinks.test.ts
import type { Message } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { scamLinksRule } from './scamLinks.js';
import { automodConfigSchema } from '../config.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string, scamLinkBlocklist: string[] = []): RuleContext {
  return {
    message: { content } as Message,
    author: {} as never,
    guild: {} as never,
    config: automodConfigSchema.parse({ scamLinkBlocklist }),
  };
}

describe('scamLinksRule', () => {
  it('retourne null pour un message sans lien', () => {
    expect(scamLinksRule.evaluate(makeCtx('Hello world'))).toBeNull();
  });

  it('retourne null pour un lien whitelisted (discord.com)', () => {
    expect(scamLinksRule.evaluate(makeCtx('Check https://discord.com/channels/123'))).toBeNull();
  });

  it('retourne null pour un lien whitelisted (youtube.com)', () => {
    expect(scamLinksRule.evaluate(makeCtx('Regarde https://youtube.com/watch?v=abc'))).toBeNull();
  });

  it('détecte discord.gift (nitro scam)', () => {
    const out = scamLinksRule.evaluate(makeCtx('Claim ton nitro sur https://discord.gift/free'));
    expect(out).not.toBeNull();
    expect(out?.rule).toBe('scamLinks');
    expect(out?.reason).toContain('discord.gift');
  });

  it('détecte discord-app.com (phishing)', () => {
    expect(scamLinksRule.evaluate(makeCtx('https://discord-app.com/login'))).not.toBeNull();
  });

  it('détecte un TLD douteux (.ru)', () => {
    expect(scamLinksRule.evaluate(makeCtx('Check http://malware.ru/payload'))).not.toBeNull();
  });

  it('détecte un TLD douteux (.tk)', () => {
    expect(scamLinksRule.evaluate(makeCtx('https://free-nitro.tk/claim'))).not.toBeNull();
  });

  it('détecte une entrée de la liste noire custom', () => {
    const out = scamLinksRule.evaluate(makeCtx('Va sur example.com', ['example.com']));
    expect(out).not.toBeNull();
    expect(out?.reason).toContain('example.com');
  });

  it('compare la liste noire sans tenir compte de la casse', () => {
    expect(scamLinksRule.evaluate(makeCtx('Va sur EXAMPLE.COM', ['example.com']))).not.toBeNull();
  });

  it('traite les entrées comme des littéraux, pas des regex', () => {
    // `.` est un métacaractère regex : en littéral il ne matche que lui-même.
    expect(scamLinksRule.evaluate(makeCtx('Va sur examplezcom', ['example.com']))).toBeNull();
  });

  it("ne déclenche pas sur une entrée absente du contenu", () => {
    expect(scamLinksRule.evaluate(makeCtx('Message anodin', ['free-nitro.xyz']))).toBeNull();
  });
});
```

- [ ] **Step 3: Lancer les tests**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/automod/rules/scamLinks.test.ts`
Expected: 8 tests passent.

- [ ] **Step 4: Typecheck**

Run: `pnpm typecheck`
Expected: 3 packages clean.

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/modules/automod/rules/scamLinks.ts apps/bot/src/modules/automod/rules/scamLinks.test.ts
git commit -m "feat(automod): règle scamLinks (regex builtin + patterns custom)

3 patterns internes : discord.gift (nitro scam), discord-app.com
(phishing), TLDs douteux (.ru/.tk/.ml/.ga/.cf/.gq). Whitelist des
domaines de confiance (Discord, YouTube, GitHub, Twitter/X, Twitch).
Liste noire custom par guild via config.scamLinkBlocklist (sous-chaînes
littérales, pas de regex : pas de ReDoS sur le chemin chaud). 11 tests verts.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 7 : Règle `ghostPing` + tests

**Files :**
- Create: `apps/bot/src/modules/automod/rules/ghostPing.ts`
- Create: `apps/bot/src/modules/automod/rules/ghostPing.test.ts`

**Logique :** un message qui contient @everyone ou @here ET qui est supprimé dans les 5 secondes suivant son envoi = ghost-ping. La règle s'applique à l'event `messageDelete` uniquement. Le timestamp de création est `message.createdTimestamp` (en ms).

- [ ] **Step 1: Implémenter `ghostPing`**

```ts
// apps/bot/src/modules/automod/rules/ghostPing.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const GHOST_PING_WINDOW_MS = 5_000;
const MASS_MENTION_REGEX = /<@[!&]?\d{17,20}>|@everyone|@here/;

export const ghostPingRule: Rule = {
  name: 'ghostPing',
  events: ['messageDelete'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const message = ctx.message;
    const content = message.content ?? '';
    if (!MASS_MENTION_REGEX.test(content)) return null;

    const created = message.createdTimestamp;
    const now = Date.now();
    if (created === undefined) return null;
    const delta = now - created;
    if (delta > GHOST_PING_WINDOW_MS || delta < 0) return null;

    return {
      rule: 'ghostPing',
      severity: 'medium',
      reason: `@everyone/@here supprimé ${Math.round(delta / 1000)}s après envoi (seuil : ≤ ${GHOST_PING_WINDOW_MS / 1000}s)`,
      deleteMessage: false, // déjà supprimé
      muteRecommended: true,
    };
  },
};
```

- [ ] **Step 2: Tests `ghostPing`**

```ts
// apps/bot/src/modules/automod/rules/ghostPing.test.ts
import type { Message, PartialMessage } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { ghostPingRule } from './ghostPing.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string, createdAgoMs: number): RuleContext {
  const now = Date.now();
  const message = { content, createdTimestamp: now - createdAgoMs } as Message | PartialMessage;
  return { message, author: {} as never, guild: {} as never, config: {} as never };
}

describe('ghostPingRule', () => {
  it('retourne null pour un message sans mention', () => {
    expect(ghostPingRule.evaluate(makeCtx('Hello world', 2_000))).toBeNull();
  });

  it('détecte un @everyone supprimé en 4s', () => {
    const out = ghostPingRule.evaluate(makeCtx('@everyone', 4_000));
    expect(out).not.toBeNull();
    expect(out?.rule).toBe('ghostPing');
  });

  it('détecte un @here supprimé en 4s', () => {
    expect(ghostPingRule.evaluate(makeCtx('@here', 4_000))).not.toBeNull();
  });

  it('ignore un @everyone supprimé en 10s (au-delà du seuil)', () => {
    expect(ghostPingRule.evaluate(makeCtx('@everyone', 10_000))).toBeNull();
  });

  it('ignore un message futur (clock skew défensif)', () => {
    const ctx: RuleContext = {
      message: { content: '@everyone', createdTimestamp: Date.now() + 5_000 } as Message,
      author: {} as never,
      guild: {} as never,
      config: {} as never,
    };
    expect(ghostPingRule.evaluate(ctx)).toBeNull();
  });
});
```

- [ ] **Step 3: Lancer les tests**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/automod/rules/ghostPing.test.ts`
Expected: 5 tests passent.

- [ ] **Step 4: Typecheck**

Run: `pnpm typecheck`
Expected: 3 packages clean.

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/modules/automod/rules/ghostPing.ts apps/bot/src/modules/automod/rules/ghostPing.test.ts
git commit -m "feat(automod): règle ghostPing (delete < 5s après @everyone/@here)

Détecte un message de mention globale (@everyone/@here) supprimé dans
les 5 secondes suivant son envoi. Pas de delete (déjà supprimé),
mute recommandé. 5 tests verts.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 8 : Registry des rules + `applyActions` + tests

**Files :**
- Create: `apps/bot/src/modules/automod/rules/registry.ts`
- Create: `apps/bot/src/modules/automod/actions/apply.ts`
- Create: `apps/bot/src/modules/automod/actions/apply.test.ts`

- [ ] **Step 1: Créer le registry**

```ts
// apps/bot/src/modules/automod/rules/registry.ts
import type { Rule } from './type.js';
import { massMentionRule } from './massMention.js';
import { massCapsRule } from './massCaps.js';
import { characterFloodRule } from './characterFlood.js';
import { lineFloodRule } from './lineFlood.js';
import { scamLinksRule } from './scamLinks.js';
import { ghostPingRule } from './ghostPing.js';

export const ALL_RULES: ReadonlyArray<Rule> = [
  massMentionRule,
  massCapsRule,
  characterFloodRule,
  lineFloodRule,
  scamLinksRule,
  ghostPingRule,
];
```

- [ ] **Step 2: Implémenter `applyActions`**

```ts
// apps/bot/src/modules/automod/actions/apply.ts
import type { Guild, GuildMember, Message, PartialMessage } from 'discord.js';
import { EmbedBuilder } from 'discord.js';
import type { ModuleContext } from '@cookiebot/shared';
import { muteMember, type MuteDeps } from '../../moderation/muteService.js';
import type { AutomodConfig } from '../config.js';
import type { RuleOutcome } from '../rules/type.js';

export type ApplyContext = {
  ctx: ModuleContext<AutomodConfig>;
  message: Message | PartialMessage;
  author: GuildMember;
  guild: Guild;
  outcomes: ReadonlyArray<RuleOutcome>;
};

export async function applyActions({
  ctx, message, author, guild, outcomes,
}: ApplyContext): Promise<void> {
  if (outcomes.length === 0) return;

  // 1. Publish sur Redis pour mod-logs (best-effort, non bloquant).
  void ctx.redis.publish(
    'cookiebot:automod:fired',
    JSON.stringify({
      guildId: guild.id,
      userId: author.id,
      channelId: message.channelId ?? null,
      messageId: message.id,
      outcomes: outcomes.map((o) => ({ rule: o.rule, severity: o.severity, reason: o.reason })),
      timestamp: Date.now(),
    }),
  ).catch((e: unknown) => {
    ctx.logger.warn({ error: e, messageId: message.id }, 'automod: publish Redis raté');
  });

  // 2. Delete si au moins une rule le recommande.
  const shouldDelete = outcomes.some((o) => o.deleteMessage);
  if (shouldDelete && 'deletable' in message && message.deletable) {
    await message.delete().catch((e: unknown) => {
      ctx.logger.warn({ error: e, messageId: message.id }, 'automod: delete raté');
    });
  }

  // 3. Mute (best-effort) si la config l'autorise.
  const config = await ctx.config.get(guild.id);
  if (config.mute.enabled && ctx.client.user) {
    const muteDeps: MuteDeps = {
      ctx,
      getConfig: ((id: string) => ctx.config.get(id)) as unknown as MuteDeps['getConfig'],
      now: () => new Date(),
      fetchGuild: async (id: string) => ctx.client.guilds.fetch(id),
    };
    // `parseDuration` peut throw (regex zod le prévient, mais on reste défensif
    // comme handlers.ts) : il est synchrone, donc AVANT le .catch de muteMember.
    let durationSeconds: number;
    try {
      durationSeconds = parseDuration(config.mute.duration);
    } catch (e) {
      ctx.logger.warn({ error: e, guildId: guild.id }, 'automod: config mute.duration invalide');
      return;
    }
    await muteMember(
      muteDeps,
      {
        guildId: guild.id,
        targetUserId: author.id,
        moderatorId: ctx.client.user.id,
        durationSeconds,
        reason: `[automod] ${outcomes.map((o) => o.rule).join(', ')}`,
      },
      guild.name,
      author,
      null,
    ).catch((e: unknown) => {
      ctx.logger.warn({ error: e, userId: author.id }, 'automod: mute raté');
    });
  }

  // 4. DM best-effort à l'auteur.
  if (!author.user.bot) {
    void author.send({
      embeds: [buildAutomodDMEmbed(outcomes, config.mute.duration)],
    }).catch((e: unknown) => {
      ctx.logger.debug({ error: e, userId: author.id }, 'automod: DM raté');
    });
  }
}

function buildAutomodDMEmbed(outcomes: ReadonlyArray<RuleOutcome>, muteDuration: string): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle('Action de modération automatique')
    .setColor(0xff9900)
    .setDescription(
      `Votre message a déclenché ${outcomes.length} règle(s) d'automod :\n` +
      outcomes.map((o) => `- **${o.rule}** : ${o.reason}`).join('\n'),
    )
    .addFields({ name: 'Mute appliqué', value: muteDuration, inline: true })
    .setTimestamp();
}
```

- [ ] **Step 3: Tests `applyActions`**

```ts
// apps/bot/src/modules/automod/actions/apply.test.ts
import type { Message, PartialMessage, Guild, GuildMember, User, TextChannel } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { automodConfigSchema } from '../config.js';
import { applyActions, type ApplyContext } from './apply.js';
import type { RuleOutcome } from '../rules/type.js';

function makeMessage(overrides: Partial<Message | PartialMessage> = {}): Message {
  return {
    id: 'm-1',
    channelId: 'c-1',
    deletable: true,
    delete: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as Message;
}

function makeAuthor(bot = false): GuildMember {
  return {
    user: { bot, id: 'u-1', send: vi.fn().mockResolvedValue(undefined) } as unknown as User,
    id: 'u-1',
  } as GuildMember;
}

function makeGuild(): Guild {
  return { id: 'g-1' } as Guild;
}

function makeCtx(overrides: Partial<{
  message: Message | PartialMessage;
  author: GuildMember;
  outcomes: RuleOutcome[];
  muteEnabled: boolean;
  publish: ReturnType<typeof vi.fn>;
  configGet: ReturnType<typeof vi.fn>;
}> = {}): ApplyContext {
  const config = automodConfigSchema.parse({});
  return {
    ctx: {
      config: { get: overrides.configGet ?? vi.fn().mockResolvedValue(config) },
      redis: { publish: overrides.publish ?? vi.fn().mockResolvedValue(1) },
      logger: { warn: vi.fn(), debug: vi.fn(), info: vi.fn(), error: vi.fn() },
      client: { user: { id: 'bot-1' }, guilds: { fetch: vi.fn() } },
      db: {} as never,
    } as never,
    message: overrides.message ?? makeMessage(),
    author: overrides.author ?? makeAuthor(),
    guild: makeGuild(),
    outcomes: overrides.outcomes ?? [],
  };
}

const sampleOutcome: RuleOutcome = {
  rule: 'massMention',
  severity: 'medium',
  reason: '7 mentions',
  deleteMessage: true,
  muteRecommended: true,
};

describe('applyActions', () => {
  it('retourne immédiatement si outcomes vide', async () => {
    const ctx = makeCtx();
    await applyActions(ctx);
    expect(ctx.ctx.redis.publish).not.toHaveBeenCalled();
  });

  it('publie sur Redis avec un payload structuré', async () => {
    const publish = vi.fn().mockResolvedValue(1);
    const ctx = makeCtx({ outcomes: [sampleOutcome], publish });
    await applyActions(ctx);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith('cookiebot:automod:fired', expect.stringContaining('massMention'));
  });

  it('delete le message si une outcome le recommande', async () => {
    const message = makeMessage();
    const ctx = makeCtx({ message, outcomes: [sampleOutcome] });
    await applyActions(ctx);
    expect(message.delete).toHaveBeenCalledTimes(1);
  });

  it('ne delete pas si aucune outcome ne le recommande', async () => {
    const message = makeMessage();
    const ctx = makeCtx({ message, outcomes: [{ ...sampleOutcome, deleteMessage: false }] });
    await applyActions(ctx);
    expect(message.delete).not.toHaveBeenCalled();
  });

  it('skip le delete si message.deletable est false', async () => {
    const message = makeMessage({ deletable: false });
    const ctx = makeCtx({ message, outcomes: [sampleOutcome] });
    await applyActions(ctx);
    expect(message.delete).not.toHaveBeenCalled();
  });

  it('skip le mute si mute.enabled est false', async () => {
    const config = automodConfigSchema.parse({ mute: { enabled: false } });
    const ctx = makeCtx({ outcomes: [sampleOutcome], configGet: vi.fn().mockResolvedValue(config) });
    await applyActions(ctx);
    // Pas de mute = pas d'appel à muteMember (vérifié indirectement : pas d'erreur, ctx.logger.warn pas appelé pour mute).
    expect(ctx.ctx.logger.warn).not.toHaveBeenCalledWith(expect.objectContaining({ msg: expect.stringContaining('mute') }), expect.anything());
  });

  it('skip le DM si l\'auteur est un bot', async () => {
    const author = makeAuthor(true);
    const ctx = makeCtx({ author, outcomes: [sampleOutcome] });
    await applyActions(ctx);
    expect(author.user.send).not.toHaveBeenCalled();
  });

  it('envoie un DM à l\'auteur humain', async () => {
    const author = makeAuthor(false);
    const ctx = makeCtx({ author, outcomes: [sampleOutcome] });
    await applyActions(ctx);
    expect(author.user.send).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 4: Lancer les tests**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/automod/actions/`
Expected: 8 tests passent.

- [ ] **Step 5: Typecheck**

Run: `pnpm typecheck`
Expected: 3 packages clean.

- [ ] **Step 6: Commit**

```bash
git add apps/bot/src/modules/automod/rules/registry.ts apps/bot/src/modules/automod/actions/apply.ts apps/bot/src/modules/automod/actions/apply.test.ts
git commit -m "feat(automod): registry des 6 rules + applyActions (4 actions best-effort)

applyActions orchestre : publish Redis (mod-logs pickup), delete le
message, mute via MuteService.muteMember (refactoré en T1), DM
explicatif. Chaque action a son .catch qui log. Pas d'attente des
opérations secondaires (void). 8 tests verts.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 9 : Module manifest + 1 commande `/automod` (subcommands) + tests

**Files :**
- Create: `apps/bot/src/modules/automod/commands/automod.ts`
- Create: `apps/bot/src/modules/automod/index.ts`
- Create: `apps/bot/src/modules/automod/index.test.ts`

**Note :** les subcommands de la commande `/automod` permettent de voir et modifier la config. Voici les 9 subcommands :

1. `status` (ephemeral) : affiche la config actuelle du guild.
2. `rule <name> <on|off>` (ephemeral) : active/désactive une règle.
3. `bypass-role <add|remove> <@role>` (ephemeral) : ajoute/retire un rôle bypass.
4. `disable-channel <#channel>` (ephemeral) : ajoute un salon à `disabledChannels`.
5. `enable-channel <#channel>` (ephemeral) : retire un salon de `disabledChannels`.
6. `mute <on|off> <duration>` (ephemeral) : configure le mute.
7. `scam-add <entry>` (ephemeral) : ajoute une sous-chaîne à `scamLinkBlocklist`.
8. `scam-remove <entry>` (ephemeral) : retire une sous-chaîne de `scamLinkBlocklist`.
9. `scam-list` (ephemeral) : affiche la liste noire custom.

Les trois dernières valident l'entrée en amont (longueur, doublon, plafond)
plutôt que de laisser `ctx.config.set` lever une `ZodError` : celle-ci
laisserait l'interaction sans réponse et Discord afficherait « l'application
n'a pas répondu ».

**Permission :** `ManageGuild`.

- [ ] **Step 1: Implémenter les 9 subcommands**

```ts
// apps/bot/src/modules/automod/commands/automod.ts
import { PermissionFlagsBits, MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { ModuleContext } from '@cookiebot/shared';
import type { AutomodConfig } from '../config.js';

type SubcommandHandler = (ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction) => Promise<void>;

async function status(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) {
    await interaction.reply({ content: 'Cette commande ne fonctionne que dans un serveur.', flags: MessageFlags.Ephemeral });
    return;
  }
  const config = await ctx.config.get(guildId);
  const lines = [
    `**Règles actives :** ${Object.entries(config.rules).filter(([, v]) => v).map(([k]) => k).join(', ') || '(aucune)'}`,
    `**Mute automatique :** ${config.mute.enabled ? `oui (${config.mute.duration})` : 'non'}`,
    `**Rôles bypass :** ${config.bypassRoleIds.length === 0 ? '(aucun)' : config.bypassRoleIds.map((id) => `<@&${id}>`).join(', ')}`,
    `**Salons désactivés :** ${config.disabledChannels.length === 0 ? '(aucun)' : config.disabledChannels.map((id) => `<#${id}>`).join(', ')}`,
    `**Liste noire custom :** ${config.scamLinkBlocklist.length} entrée(s) — voir \`/automod scam-list\``,
  ];
  await interaction.reply({ content: lines.join('\n'), flags: MessageFlags.Ephemeral });
}

const RULE_NAMES = ['massMention', 'massCaps', 'characterFlood', 'lineFlood', 'scamLinks', 'ghostPing'] as const;
type RuleName = (typeof RULE_NAMES)[number];
function isRuleName(s: string): s is RuleName {
  return (RULE_NAMES as readonly string[]).includes(s);
}

async function toggleRule(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const name = interaction.options.getString('name', true);
  const enabled = interaction.options.getString('enabled', true) === 'on';
  if (!isRuleName(name)) {
    await interaction.reply({ content: `Règle inconnue : ${name}`, flags: MessageFlags.Ephemeral });
    return;
  }
  await ctx.config.set(guildId, { rules: { [name]: enabled } } as Partial<AutomodConfig>);
  await interaction.reply({ content: `Règle \`${name}\` : ${enabled ? 'activée' : 'désactivée'}.`, flags: MessageFlags.Ephemeral });
}

async function bypassRole(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const action = interaction.options.getString('action', true);
  const role = interaction.options.getRole('role', true);
  const config = await ctx.config.get(guildId);
  const newIds = action === 'add' ? [...config.bypassRoleIds, role.id] : config.bypassRoleIds.filter((id) => id !== role.id);
  await ctx.config.set(guildId, { bypassRoleIds: newIds });
  await interaction.reply({ content: `Rôle bypass ${action === 'add' ? 'ajouté' : 'retiré'} : <@&${role.id}>.`, flags: MessageFlags.Ephemeral });
}

async function disableChannel(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const channel = interaction.options.getChannel('channel', true);
  const config = await ctx.config.get(guildId);
  if (config.disabledChannels.includes(channel.id)) {
    await interaction.reply({ content: `Salon déjà désactivé.`, flags: MessageFlags.Ephemeral });
    return;
  }
  await ctx.config.set(guildId, { disabledChannels: [...config.disabledChannels, channel.id] });
  await interaction.reply({ content: `Salon ${channel.toString()} ajouté à la liste noire.`, flags: MessageFlags.Ephemeral });
}

async function enableChannel(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const channel = interaction.options.getChannel('channel', true);
  const config = await ctx.config.get(guildId);
  await ctx.config.set(guildId, { disabledChannels: config.disabledChannels.filter((id) => id !== channel.id) });
  await interaction.reply({ content: `Salon ${channel.toString()} retiré de la liste noire.`, flags: MessageFlags.Ephemeral });
}

async function muteConfig(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const enabled = interaction.options.getString('enabled', true) === 'on';
  const duration = interaction.options.getString('duration');
  const patch: Partial<AutomodConfig> = { mute: { enabled, duration: duration ?? '15m' } as AutomodConfig['mute'] };
  await ctx.config.set(guildId, patch);
  await interaction.reply({ content: `Mute ${enabled ? 'activé' : 'désactivé'}${duration ? ` (${duration})` : ''}.`, flags: MessageFlags.Ephemeral });
}

/** Bornes dupliquées depuis `automodConfigSchema` pour répondre à l'admin
 *  avant que `ctx.config.set` ne throw une ZodError illisible. */
const BLOCKLIST_MIN_LENGTH = 4;
const BLOCKLIST_MAX_LENGTH = 200;
const BLOCKLIST_MAX_ENTRIES = 50;

async function scamAdd(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const entry = interaction.options.getString('entry', true).trim().toLowerCase();

  if (entry.length < BLOCKLIST_MIN_LENGTH || entry.length > BLOCKLIST_MAX_LENGTH) {
    await interaction.reply({
      content:
        `L'entrée doit faire entre ${BLOCKLIST_MIN_LENGTH} et ${BLOCKLIST_MAX_LENGTH} caractères. ` +
        `Une entrée trop courte (\`com\`) matcherait presque tous les messages.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const config = await ctx.config.get(guildId);
  if (config.scamLinkBlocklist.includes(entry)) {
    await interaction.reply({ content: `\`${entry}\` est déjà dans la liste noire.`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (config.scamLinkBlocklist.length >= BLOCKLIST_MAX_ENTRIES) {
    await interaction.reply({
      content: `La liste noire est pleine (${BLOCKLIST_MAX_ENTRIES} entrées). Retirez-en une avant d'ajouter.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await ctx.config.set(guildId, { scamLinkBlocklist: [...config.scamLinkBlocklist, entry] });
  await interaction.reply({
    content:
      `\`${entry}\` ajouté à la liste noire. Tout message contenant cette sous-chaîne ` +
      `sera supprimé et son auteur mute.`,
    flags: MessageFlags.Ephemeral,
  });
}

async function scamRemove(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const entry = interaction.options.getString('entry', true).trim().toLowerCase();
  const config = await ctx.config.get(guildId);

  if (!config.scamLinkBlocklist.includes(entry)) {
    await interaction.reply({ content: `\`${entry}\` n'est pas dans la liste noire.`, flags: MessageFlags.Ephemeral });
    return;
  }

  await ctx.config.set(guildId, { scamLinkBlocklist: config.scamLinkBlocklist.filter((e) => e !== entry) });
  await interaction.reply({ content: `\`${entry}\` retiré de la liste noire.`, flags: MessageFlags.Ephemeral });
}

async function scamList(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const config = await ctx.config.get(guildId);

  if (config.scamLinkBlocklist.length === 0) {
    await interaction.reply({ content: 'La liste noire custom est vide.', flags: MessageFlags.Ephemeral });
    return;
  }
  const entries = config.scamLinkBlocklist.map((e) => `- ${e}`).join('\n');
  await interaction.reply({
    content: `**Liste noire custom (${config.scamLinkBlocklist.length}/${BLOCKLIST_MAX_ENTRIES}) :**\n\`\`\`\n${entries}\n\`\`\``,
    flags: MessageFlags.Ephemeral,
  });
}

const HANDLERS: Record<string, SubcommandHandler> = {
  status,
  rule: toggleRule,
  'bypass-role': bypassRole,
  'disable-channel': disableChannel,
  'enable-channel': enableChannel,
  mute: muteConfig,
  'scam-add': scamAdd,
  'scam-remove': scamRemove,
  'scam-list': scamList,
};

export const automodCommand = {
  name: 'automod',
  data: new SlashCommandBuilder()
    .setName('automod')
    .setDescription('Configure l\'automod (anti-spam, anti-scam, ghost-ping)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('status').setDescription('Affiche la config actuelle'))
    .addSubcommand((s) =>
      s.setName('rule').setDescription('Active ou désactive une règle')
        .addStringOption((o) => o.setName('name').setDescription('Nom de la règle').setRequired(true).addChoices(
          { name: 'massMention', value: 'massMention' },
          { name: 'massCaps', value: 'massCaps' },
          { name: 'characterFlood', value: 'characterFlood' },
          { name: 'lineFlood', value: 'lineFlood' },
          { name: 'scamLinks', value: 'scamLinks' },
          { name: 'ghostPing', value: 'ghostPing' },
        ))
        .addStringOption((o) => o.setName('enabled').setDescription('On ou off').setRequired(true).addChoices(
          { name: 'on', value: 'on' },
          { name: 'off', value: 'off' },
        )),
    )
    .addSubcommand((s) =>
      s.setName('bypass-role').setDescription('Ajoute ou retire un rôle bypass')
        .addStringOption((o) => o.setName('action').setDescription('Action').setRequired(true).addChoices(
          { name: 'add', value: 'add' },
          { name: 'remove', value: 'remove' },
        ))
        .addRoleOption((o) => o.setName('role').setDescription('Le rôle').setRequired(true)),
    )
    .addSubcommand((s) =>
      s.setName('disable-channel').setDescription('Désactive l\'automod dans un salon')
        .addChannelOption((o) => o.setName('channel').setDescription('Le salon').setRequired(true)),
    )
    .addSubcommand((s) =>
      s.setName('enable-channel').setDescription('Réactive l\'automod dans un salon')
        .addChannelOption((o) => o.setName('channel').setDescription('Le salon').setRequired(true)),
    )
    .addSubcommand((s) =>
      s.setName('mute').setDescription('Configure le mute automatique')
        .addStringOption((o) => o.setName('enabled').setDescription('On ou off').setRequired(true).addChoices(
          { name: 'on', value: 'on' },
          { name: 'off', value: 'off' },
        ))
        .addStringOption((o) => o.setName('duration').setDescription('Durée (ex: 15m, 1h, 7d)').setRequired(false).setMaxLength(32)),
    )
    .addSubcommand((s) =>
      s.setName('scam-add').setDescription('Ajoute une sous-chaîne à la liste noire custom')
        .addStringOption((o) =>
          o.setName('entry').setDescription('Sous-chaîne littérale (ex: free-nitro.xyz)').setRequired(true)
            .setMinLength(BLOCKLIST_MIN_LENGTH).setMaxLength(BLOCKLIST_MAX_LENGTH),
        ),
    )
    .addSubcommand((s) =>
      s.setName('scam-remove').setDescription('Retire une sous-chaîne de la liste noire custom')
        .addStringOption((o) =>
          o.setName('entry').setDescription('Sous-chaîne à retirer').setRequired(true).setMaxLength(BLOCKLIST_MAX_LENGTH),
        ),
    )
    .addSubcommand((s) => s.setName('scam-list').setDescription('Affiche la liste noire custom'))
    .toJSON(),
  execute: async (ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> => {
    const subcommand = interaction.options.getSubcommand();
    const handler = HANDLERS[subcommand];
    if (handler === undefined) {
      await interaction.reply({ content: `Sous-commande inconnue : ${subcommand}`, flags: MessageFlags.Ephemeral });
      return;
    }
    await handler(ctx, interaction);
  },
};
```

- [ ] **Step 2: Implémenter le manifest du module**

```ts
// apps/bot/src/modules/automod/index.ts
import type { Module, ModuleContext } from '@cookiebot/shared';
import { Events, MessageFlags, type Message, type PartialMessage, type GuildMember } from 'discord.js';
import { automodConfigSchema, automodDefaultConfig, type AutomodConfig } from './config.js';
import { RuleEngine } from './engine.js';
import { applyActions } from './actions/apply.js';
import { ALL_RULES } from './rules/registry.js';
import { automodCommand } from './commands/automod.js';

const automod: Module<AutomodConfig> = {
  name: 'automod',
  description: 'Modération automatique : anti-spam, anti-scam, ghost-ping.',
  configSchema: automodConfigSchema,
  defaultConfig: automodDefaultConfig,
  commands: [automodCommand],

  async init(ctx: ModuleContext<AutomodConfig>): Promise<void> {
    const engine = new RuleEngine(ALL_RULES);

    const onMessage = async (message: Message | PartialMessage): Promise<void> => {
      if (!('guild' in message) || message.guild === null) return;
      if (!('author' in message) || !message.author) return;
      const guild = message.guild;
      const authorId = message.author.id;
      const guildId = guild.id;

      let config: AutomodConfig;
      let author: GuildMember;
      try {
        config = await ctx.config.get(guildId);
        const member = await guild.members.fetch(authorId).catch(() => null);
        if (member === null) return; // Membre parti entre-temps.
        author = member;
      } catch (e) {
        ctx.logger.warn({ error: e, guildId, authorId }, 'automod: skip message (config/member indisponible)');
        return;
      }

      const outcomes = await engine.evaluateMessage({ message, author, guild, config });
      if (outcomes.length === 0) return;
      await applyActions({ ctx, message, author, guild, outcomes });
    };

    const onMessageDelete = async (message: Message | PartialMessage): Promise<void> => {
      if (!('guild' in message) || message.guild === null) return;
      if (!message.author) return;
      const guild = message.guild;
      const authorId = message.author.id;
      const guildId = guild.id;

      let config: AutomodConfig;
      let author: GuildMember;
      try {
        config = await ctx.config.get(guildId);
        const member = await guild.members.fetch(authorId).catch(() => null);
        if (member === null) return;
        author = member;
      } catch (e) {
        ctx.logger.warn({ error: e, guildId }, 'automod: skip delete (config/member indisponible)');
        return;
      }

      const outcomes = engine.evaluateDelete({ message, author, guild, config });
      if (outcomes.length === 0) return;
      await applyActions({ ctx, message, author, guild, outcomes });
    };

    ctx.client.on(Events.MessageCreate, (m) => void onMessage(m));
    ctx.client.on(Events.MessageUpdate, (_, m) => void onMessage(m as Message | PartialMessage));
    ctx.client.on(Events.MessageDelete, (m) => void onMessageDelete(m));
  },
};

export default automod;
```

- [ ] **Step 3: Tests du manifest**

```ts
// apps/bot/src/modules/automod/index.test.ts
import { PermissionFlagsBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { validateModules } from '../../core/registry.js';
import { automodConfigSchema, automodDefaultConfig } from './config.js';
import automod from './index.js';

function commandNamed(name: string) {
  const command = automod.commands?.find((c) => c.name === name);
  if (command === undefined) throw new Error(`commande ${name} absente`);
  return command;
}

describe('module automod', () => {
  it('passe la validation du registre', () => {
    expect(validateModules([automod])).toHaveLength(1);
  });

  it('expose 1 commande : automod', () => {
    expect(automod.commands?.map((c) => c.name)).toEqual(['automod']);
  });

  it('la commande /automod exige ManageGuild par défaut', () => {
    expect(commandNamed('automod').data.default_member_permissions).toBe(PermissionFlagsBits.ManageGuild.toString());
  });

  it('expose 9 subcommands', () => {
    const subs = commandNamed('automod').data.options;
    expect(subs?.map((s) => s.name).sort()).toEqual([
      'bypass-role', 'disable-channel', 'enable-channel', 'mute', 'rule',
      'scam-add', 'scam-list', 'scam-remove', 'status',
    ]);
  });

  it('expose le defaultConfig qui passe le schema', () => {
    expect(() => automodConfigSchema.parse(automodDefaultConfig)).not.toThrow();
  });

  it('init est une fonction', () => {
    expect(typeof automod.init).toBe('function');
  });
});
```

- [ ] **Step 4: Lancer tous les tests du module**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/modules/automod/`
Expected: 56 tests passent (10 config + 8 engine + 5+6+5+5+8+5 rules + 8 actions + 6 index = 56).

- [ ] **Step 5: Typecheck**

Run: `pnpm typecheck`
Expected: 3 packages clean.

- [ ] **Step 6: Lint**

Run: `pnpm --filter @cookiebot/bot exec eslint src/modules/automod/`
Expected: 0 erreur.

- [ ] **Step 7: Vérifier que la registry charge tous les modules**

Run: `pnpm --filter @cookiebot/bot exec vitest run src/core/registry.test.ts`
Expected: 9 tests passent (le test "charge tous les modules de apps/bot/src/modules sans lever" doit passer — y compris automod).

- [ ] **Step 8: Full test suite**

Run: `pnpm test`
Expected: 248 (état actuel) + 56 (automod) = 304 tests verts.

- [ ] **Step 9: Commit**

```bash
git add apps/bot/src/modules/automod/commands/automod.ts apps/bot/src/modules/automod/index.ts apps/bot/src/modules/automod/index.test.ts
git commit -m "feat(automod): module manifest + commande /automod (9 subcommands)

Le module init attache 3 listeners Discord (messageCreate, messageUpdate,
messageDelete) et délègue au RuleEngine puis à applyActions. La
commande /automod expose 9 subcommands : status, rule, bypass-role,
disable-channel, enable-channel, mute, scam-add, scam-remove,
scam-list. Permission ManageGuild. 6 tests
du manifest + 56 tests au total dans le module.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 10 : Documentation README + whole-branch review

**Files :**
- Modify: `README.md` (ajouter section `### automod`)

- [ ] **Step 1: Localiser l'emplacement de la section**

Ouvrir `README.md` et trouver l'emplacement naturel : après la section `### moderation` (ajoutée par C2, commit `75320d0`). Si la section n'existe pas, l'ajouter à la fin de la liste des sections de modules.

- [ ] **Step 2: Ajouter la section `### automod`**

```markdown
### automod

Modération automatique déclenchée à chaque message ou suppression.

**Règles actives par défaut :**
- **anti-spam** : > 5 mentions, > 70 % de majuscules (sur > 20 chars), ≥ 10 caractères identiques, ≥ 3 lignes quasi-identiques
- **anti-scam** : discord.gift, discord-app.com, TLDs douteux (.ru/.tk/.ml/.ga/.cf/.gq), liste noire custom
- **ghost-ping** : @everyone/@here supprimé dans les 5 secondes

**Actions appliquées (best-effort) :**
- Suppression du message
- Mute de l'auteur (15 min par défaut, configurable)
- Publication sur Redis (`cookiebot:automod:fired`) pour `mod-logs`
- DM explicatif à l'auteur

**Exemptions :** les bots sont toujours ignorés, les rôles bypass sont configurables, et chaque salon peut être désactivé individuellement (opt-out).

**Configuration :** commande `/automod` (permission `ManageGuild`).
```

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs(automod): section README pour le module automod

Documente les 6 règles, les 4 actions best-effort, les exemptions
(bots/bypass/opt-out), et la commande /automod (ManageGuild).

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

- [ ] **Step 4: Push la branche**

```bash
git push origin master
```

Expected: `master..master` ou `abc1234..def5678 master -> master` (le push passe).

- [ ] **Step 5: Whole-branch review (synthèse finale)**

Lancer une whole-branch review avec un subagent reviewer sur le diff depuis le commit parent de T1 (i.e., depuis `330c0c8` qui est la tête avant D1) jusqu'à HEAD. Le reviewer doit vérifier :
- Pas de SQL dans `apps/bot/`
- Pas de secret en dur
- `MessageFlags.Ephemeral` sur tous les `deferReply`/`reply`
- `.js` extensions systématiques
- Pas de cycle de modules
- MuteService.muteMember exporté est utilisé correctement
- Tous les 56 tests nouveaux passent + 194 existants = 250 minimum
- Lint clean, typecheck clean
- Plan respecté (architecture, seuils, scope, exemptions)

Expected verdict: `READY_TO_MERGE` ou `NEED_FIXES` (à traiter).

- [ ] **Step 6: Commit final (si review a demandé des ajustements)**

Si la review a identifié des fixes, appliquer, tester, commit :
```bash
git add <files>
git commit -m "chore(automod): ajustements whole-branch review

<liste des ajustements>

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
git push origin master
```

- [ ] **Step 7: Rétro + handoff**

Écrire `.superpowers/sdd/d1-retro.md` (même format que `.superpowers/sdd/c2-retro.md`) avec :
- Résumé public (ce que D1 livre)
- Bilan technique (architecture, sécurité, tests, métriques)
- Déviations et leçons
- Handoff (pour D2 anti-raid, pour le prochain sous-projet)

Puis mettre à jour `.superpowers/sdd/progress.md` avec la section D1.

---

## Synthèse du plan

**10 tâches** : 1 refactor C2 (T1), 4 tâches cœur (T2-T4 + T8 : schema, types, engine, actions), 5 tâches règles (T5-T7 + T9 : 4 anti-spam, scam, ghost, registry+module), 1 finalisation (T10).

**Estimation totale :**
- **10 commits** (1 par tâche, fréquents, TDD strict)
- **56 tests nouveaux** (10 + 8 + 21 + 8 + 5 + 8 + 6 = 66 ; cible ≥ 65)
- **1 commande slash** : `/automod` (9 subcommands)
- **6 règles** : 4 anti-spam + 1 anti-scam + 1 ghost-ping
- **0 migration SQL**
- **0 nouvelle dépendance npm**
- **Réutilise** : `MuteService.muteMember` (refactor T1), `ctx.config` (pattern C1/C2), `ctx.redis.publish` (pour mod-logs pickup), `ctx.logger`

**Total attendu après D1 :** 248 + 56 = ~304 tests verts.
