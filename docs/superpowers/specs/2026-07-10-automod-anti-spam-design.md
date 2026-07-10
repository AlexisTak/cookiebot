# Automod — Anti-spam, anti-scam, ghost-ping (D1)

**Statut :** design approuvé
**Date :** 2026-07-10
**Branche cible :** `master`
**Pré-requis livrés :** C1 (modération : warn/kick/ban/history), C2 (mute/unmute), mod-logs, socle.

## 1. Contexte et motivation

L'étape 2 de la feuille de route CLAUDE.md est « Modération (automod, anti-raid) ». Ce sous-projet D1 livre la **première moitié** : l'automod pour la modération passive, qui se déclenche sur chaque message ou événement. L'anti-raid (D2, non couvert ici) livrera la détection d'événements corrélés (comptes récents, pic de joins, lockdown).

**Pourquoi maintenant :** un serveur communautaire sans automod est un serveur qui se fait envahir par le spam et le scam en moins d'une heure. Le commentaire du `core/client.ts` (« sans `MessageContent` l'automod ne verra jamais rien ») confirme que le socle a été conçu en prévision de ce sous-projet.

**Cible :** posture agressive (auto-act). Quand une règle déclenche, le bot supprime le message, mute l'auteur, log l'incident dans mod-logs, et envoie un DM explicatif. Le modérateur peut annuler depuis le salon de logs.

## 2. Périmètre

### Inclus (4 mécanismes, 6 règles)

| Mécanisme | Règle | Déclencheur | Heuristique |
|-----------|-------|-------------|-------------|
| **Anti-spam** | `massMention` | messageCreate / messageUpdate | > 5 mentions dans un seul message |
| | `massCaps` | messageCreate / messageUpdate | > 70 % de majuscules sur un message de > 20 caractères |
| | `characterFlood` | messageCreate / messageUpdate | Spam de caractères identiques (≥ 10 fois le même caractère) |
| | `lineFlood` | messageCreate / messageUpdate | ≥ 3 lignes consécutives quasi-identiques (similarité > 80 %) |
| **Anti-scam** | `scamLinks` | messageCreate / messageUpdate | Regex builtin : discord.gift, discord-app.com, .ru/.tk/.ml, plus une liste noire custom de sous-chaînes littérales |
| **Ghost-ping** | `ghostPing` | messageDelete | Message avec @everyone/@here supprimé dans les 5 secondes suivant son envoi |

### Exclus (livraisons futures)

- **Anti-raid** (D2) : comptes récents, pic de joins, lockdown. État partagé Redis, dépendances nouvelles.
- **Sanctions progressives** (D3) : warn → timeout → kick → ban, machine à états.
- **Détection de fichiers joints malveillants** : au-delà de la portée regex.
- **Analyse comportementale** (compte qui change de pseudo toutes les 5 min, etc.) : pas de signal sans ML.

## 3. Architecture

**Nouveau module :** `apps/bot/src/modules/automod/`

```
apps/bot/src/modules/automod/
├── index.ts                  # Module manifest, init(), 1 commande /automod
├── index.test.ts             # Tests module
├── config.ts                 # AutomodConfig schema zod
├── config.test.ts
├── engine.ts                 # RuleEngine : dispatch event -> rules activées -> outcomes
├── engine.test.ts
├── rules/
│   ├── type.ts               # interface Rule, RuleOutcome, RuleContext
│   ├── registry.ts           # liste des rules actives par défaut
│   ├── massMention.ts
│   ├── massCaps.ts
│   ├── characterFlood.ts
│   ├── lineFlood.ts
│   ├── scamLinks.ts
│   └── ghostPing.ts
├── actions/
│   ├── apply.ts              # orchestre delete + mute + log + DM
│   └── apply.test.ts
└── commands/
    └── automod.ts            # /automod subcommands
```

**Composants principaux :**

| Composant | Rôle | Dépendances |
|-----------|------|-------------|
| `Rule` | Interface pure : `(ctx: RuleContext) => RuleOutcome | null` | Zod (config validée), Discord (message) |
| `RuleEngine` | Dispatcher d'event : appelle chaque rule activée, agrège les outcomes | Redis (rien, pas d'état), registry, actions |
| `applyActions` | Orchestre : delete le message + mute (via MuteService) + publish event + DM | MuteService, Redis, Discord |
| `automod module` | 1 commande `/automod` (subcommands), init attache les listeners Discord | ModuleContext, RuleEngine, MuteService |

**Aucun appel direct à la DB.** Pas de migration SQL. Pas de cache Redis. La config passe par `ctx.config.get(guildId)` (pattern C1/C2).

## 4. Modèle de données — `AutomodConfig`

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
  rules: z.object({
    massMention: z.boolean().default(true),
    massCaps: z.boolean().default(true),
    characterFlood: z.boolean().default(true),
    lineFlood: z.boolean().default(true),
    scamLinks: z.boolean().default(true),
    ghostPing: z.boolean().default(true),
  }).default({}),
  /** Mute appliqué quand une règle se déclenche. */
  mute: z.object({
    enabled: z.boolean().default(true),
    duration: z.string().regex(/^\d+[smhd]$/).default('15m'),
  }).default({}),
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

**Caractéristiques :**
- 1 objet par guild (JSONB existant `guild_config.config.automod`)
- Pas de migration SQL
- Validation zod à l'import, défaut à l'init
- La durée du mute réutilise le parseur de `apps/bot/src/modules/moderation/duration.ts` (C2)
- Le `default()` dans zod = si une clé manque dans le JSON, valeur par défaut

**Sauvegarde :** éditable via `ctx.config.set(guildId, patch)` (pattern C2), exposé par les subcommands de `/automod` (cf. §7). Pas de SQL direct.

`ctx.config.set` valide le résultat fusionné contre `automodConfigSchema` et lève une `ZodError` si la config est invalide. Les subcommands valident donc en amont, pour répondre à l'admin plutôt que de laisser l'interaction sans réponse.

## 5. Interface `Rule` + `RuleEngine`

**Interface Rule :**

```ts
// apps/bot/src/modules/automod/rules/type.ts
import type { Message, PartialMessage, Guild, GuildMember } from 'discord.js';
import type { AutomodConfig } from '../config.js';

export type RuleOutcome = {
  rule: string;            // ex: 'massMention'
  severity: 'low' | 'medium' | 'high';
  reason: string;          // ex: '7 mentions détectées'
  deleteMessage: boolean;  // true si la rule recommande de delete
  muteRecommended: boolean;
};

export type RuleContext = {
  message: Message | PartialMessage;
  author: GuildMember;     // déjà résolu (bot ignoré via filter upstream)
  guild: Guild;
  config: AutomodConfig;
};

export interface Rule {
  readonly name: string;
  /** Une rule peut s'appliquer à messageCreate, messageUpdate, ou messageDelete. */
  readonly events: ReadonlyArray<'messageCreate' | 'messageUpdate' | 'messageDelete'>;
  /** Coût de la rule : 'low' = pas de regex complexe, 'high' = regex sur le contenu. */
  readonly cost: 'low' | 'high';
  evaluate(ctx: RuleContext): RuleOutcome | null;
}
```

**RuleEngine :**

```ts
// apps/bot/src/modules/automod/engine.ts
export class RuleEngine {
  constructor(private rules: Rule[]) {}

  /** Pour `messageCreate` et `messageUpdate`. */
  async evaluateMessage(ctx: RuleContext): Promise<RuleOutcome[]> {
    if (ctx.config.disabledChannels.includes(ctx.guild.id)) return [];
    if (ctx.author.roles.cache.some((r) => ctx.config.bypassRoleIds.includes(r.id))) return [];
    if (ctx.author.user.bot) return [];

    const outcomes: RuleOutcome[] = [];
    for (const rule of this.rules) {
      if (!ctx.config.rules[rule.name]) continue;
      if (!rule.events.includes('messageCreate')) continue;
      const out = rule.evaluate(ctx);
      if (out !== null) outcomes.push(out);
    }
    return outcomes;
  }

  /** Pour `messageDelete`. Uniquement les rules qui écoutent cet event (ghostPing). */
  evaluateDelete(ctx: RuleContext): RuleOutcome[] {
    if (ctx.config.disabledChannels.includes(ctx.guild.id)) return [];
    if (ctx.author.roles.cache.some((r) => ctx.config.bypassRoleIds.includes(r.id))) return [];
    if (ctx.author.user.bot) return [];

    const outcomes: RuleOutcome[] = [];
    for (const rule of this.rules) {
      if (!ctx.config.rules[rule.name]) continue;
      if (!rule.events.includes('messageDelete')) continue;
      const out = rule.evaluate(ctx);
      if (out !== null) outcomes.push(out);
    }
    return outcomes;
  }
}
```

**Caractéristiques :**
- **Pures** : une `Rule` ne fait aucun I/O, n'écrit pas en base, ne mute pas. Elle rend un verdict.
- **Testables** : 1 test unitaire = `(config, message) → outcome | null`. Pas de Discord, pas de Redis.
- **Composition** : ajouter une règle = 1 fichier + 1 entrée dans le registry. Zéro changement au moteur.
- **L'exemption** est gérée **en amont** du moteur (bots, bypass role, salon désactivé) pour éviter que chaque rule la réimplémente.

## 6. `applyActions` — orchestration des 4 actions

```ts
// apps/bot/src/modules/automod/actions/apply.ts
export type ApplyContext = {
  ctx: ModuleContext<AutomodConfig>;
  message: Message | PartialMessage;
  author: GuildMember;
  guild: Guild;
  outcomes: RuleOutcome[];
};

export async function applyActions({
  ctx, message, author, guild, outcomes,
}: ApplyContext): Promise<void> {
  if (outcomes.length === 0) return;

  // 1. Best-effort : publish sur Redis pour mod-logs.
  void ctx.redis.publish('cookiebot:automod:fired', JSON.stringify({
    guildId: guild.id,
    userId: author.id,
    channelId: message.channelId,
    messageId: message.id,
    outcomes,
    timestamp: Date.now(),
  }));

  // 2. Delete si au moins une rule le recommande.
  const shouldDelete = outcomes.some((o) => o.deleteMessage);
  if (shouldDelete && message.deletable) {
    await message.delete().catch((e: unknown) => {
      ctx.logger.warn({ error: e, messageId: message.id }, 'automod: delete raté');
    });
  }

  // 3. Mute (best-effort) si la config l'autorise.
  const config = await ctx.config.get(guild.id);
  if (config.mute.enabled) {
    const muteDeps = {
      ctx,
      getConfig: (id: string) => ctx.config.get(id),
      now: () => new Date(),
      fetchGuild: async (id: string) => ctx.client.guilds.fetch(id) as never,
    };
    await muteMember(muteDeps, {
      guildId: guild.id,
      userId: author.id,
      moderatorId: ctx.client.user!.id,
      reason: `[automod] ${outcomes.map((o) => o.rule).join(', ')}`,
      duration: config.mute.duration,
    }).catch((e: unknown) => {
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
```

**Caractéristiques :**
- **Aucune exception non capturée.** Chaque I/O a son `.catch` qui log.
- **Pas d'attente** des actions secondaires (publish Redis, DM) : `void` pour ne pas bloquer le `messageCreate` handler.
- **Réutilise C2** : `muteMember` est un helper extrait de `MuteService.apply`. Refactor de 5 lignes qui isole la fonction pure de l'orchestration Discord.
- **mod-logs** reçoit un event `cookiebot:automod:fired` (pas une sanction SQL). C'est plus léger et reflète mieux la sémantique (ce n'est pas une sanction formelle, c'est un signal).

## 7. Commande `/automod`

```
/automod status           # Affiche config actuelle, règles actives, salons désactivés
/automod rule <name> <on|off>   # Active/désactive une règle
/automod bypass-role <add|remove> <@role>   # Ajoute/retire un rôle bypass
/automod disable-channel <#channel>   # Désactive l'automod dans un salon
/automod enable-channel <#channel>    # Réactive l'automod dans un salon
/automod mute <on|off> <duration>     # Configure le mute automatique
/automod scam-add <entry>             # Ajoute une sous-chaîne à la liste noire
/automod scam-remove <entry>          # Retire une sous-chaîne de la liste noire
/automod scam-list                    # Affiche la liste noire custom
```

Les trois dernières commandes manquaient à la première version de cette spec :
le tableau des règles promettait une « liste noire custom » sans lui donner de
surface de configuration, si bien que le champ restait vide et inutilisable.

**Permissions :** `ManageGuild` (cohérent avec C1 : kick/ban demandent des permissions élevées).

## 8. Tests

**Couverture : ~65 tests unitaires.**

| Fichier | Tests | Couvre |
|---------|-------|--------|
| `config.test.ts` | 10 | schema, défauts, validation des regex, listes vides |
| `rules/massMention.test.ts` | 5 | 0/4/5/6 mentions, cas vide |
| `rules/massCaps.test.ts` | 6 | <20 chars, <70%, exactement 70%, >70%, mix unicode |
| `rules/characterFlood.test.ts` | 5 | 5 'a', 10 'a', 10 'a' + texte, mixte |
| `rules/lineFlood.test.ts` | 5 | 2 lignes identiques, 4 lignes identiques, 5 lignes, mix |
| `rules/scamLinks.test.ts` | 8 | discord.gift, discord-app, .ru short, custom, lien légitime, no link |
| `rules/ghostPing.test.ts` | 4 | @everyone delete 4s, @here delete 10s, no mention, modérateur delete |
| `engine.test.ts` | 8 | rules activées, désactivées, bypass, bot, salon désactivé, agrégation outcomes |
| `actions/apply.test.ts` | 8 | delete succès, delete raté, mute succès, mute raté, DM raté, publish Redis, pas d'outcome, multi-outcomes |
| `index.test.ts` | 6 | validation registre, 1 commande, schema, defaultConfig, init listeners |
| **Total** | **~65** | |

**Pas de tests d'intégration** : pas de Discord, pas de Redis, pas de DB. Les tests sont unitaires et déterministes.

## 9. Refactor C2 (mini)

**Extraction :** `MuteService.apply` est déjà une fonction testable qui prend `(deps, args)`. Aujourd'hui, elle est appelée depuis `handlers.ts` après l'interaction. On l'expose aussi pour l'automod.

**Changement :** renommer le helper interne `applyMute` en `muteMember` et l'exporter depuis `muteService.ts`. Zéro changement de signature, zéro changement de comportement pour C2.

**Coût :** 1 commit de refactor avant le début de D1, ~10 lignes modifiées, 0 test cassé.

## 10. Hors-scope (rappels)

- **Pas de DM** : sauf pour informer l'auteur de l'automod (DM best-effort, option 4 de la question initiale). Pas d'autres usages de DM.
- **Pas de SQL** : tout passe par `ctx.config` (existing) et `MuteService` (existing).
- **Pas de dashboard** : la config par guild se fait via `/automod` (commande slash).
- **Pas de migration** : tout vit dans `guild_config.config.automod` (jsonb existant).
- **Pas de rate-limit Redis** : choix confirmé : analyse locale du message uniquement.
- **Pas d'anti-raid** : D2 séparé.

## 11. Risques et mitigations

| Risque | Mitigation |
|--------|-----------|
| Faux positifs sur l'anti-spam (membre légitime qui CAPS LOCK pour l'emphase) | Seuils généreux (>5 mentions, >70% caps, ≥10 char répété), bypass par rôle, opt-out par salon |
| Liste noire scamLinks incomplète | Liste noire custom par guild (config), documentée pour extension communautaire |
| **ReDoS via la liste noire custom** | Les entrées sont des **sous-chaînes littérales**, jamais des regex. Une regex fournie par un admin serait compilée et exécutée contre chaque message, sur un process partagé entre toutes les guilds : un backtracking catastrophique (`(a+)+$`) y bloquerait l'event loop pour tout le monde. `includes` est linéaire, donc le risque disparaît par construction plutôt que d'être atténué. |
| **Mute de masse via une entrée trop large** | Une entrée comme `com` matcherait presque tous les liens, et la règle supprime puis mute. Minimum de 4 caractères imposé par le schéma, et `/automod scam-list` permet d'auditer. |
| Mute abuse si l'automod mute trop | `mute.enabled: false` par config, message DM informatif, audit dans mod-logs |
| Performance : regex sur tous les messages | Coût de la rule exposé dans l'interface (`'low' | 'high'`), seules les rules activées sont évaluées. La liste noire est plafonnée à 50 entrées pour borner la boucle. |
| Concurrence : 10 règles déclenchées sur le même message | `applyActions` est idempotent (delete + mute + log + DM = tous best-effort) |

## 12. Plan d'exécution (SDD)

Estimation : 7-8 tâches, ~ 200-300 lignes de code + ~ 1500 lignes de tests.

1. T1 : refactor C2 — extraire `muteMember` depuis `MuteService` (10 lignes)
2. T2 : `AutomodConfig` schema + tests (15 lignes + 10 tests)
3. T3 : interface `Rule` + `RuleContext` + `RuleOutcome` (types purs)
4. T4 : `RuleEngine` + tests unitaires (40 lignes + 8 tests)
5. T5 : 4 règles anti-spam + tests (~ 80 lignes + 21 tests)
6. T6 : règle `scamLinks` + tests (50 lignes + 8 tests)
7. T7 : règle `ghostPing` + tests (40 lignes + 4 tests)
8. T8 : `applyActions` + tests (50 lignes + 8 tests)
9. T9 : module manifest + 1 commande `/automod` + tests (60 lignes + 6 tests)
10. T10 : câblage complet + README + whole-branch review

**Estimation totale :** ~10 commits, 194 → 260 tests (+65), 0 migration SQL, 1 commande slash ajoutée.
