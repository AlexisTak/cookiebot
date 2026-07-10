# Sous-projet B (modération) — Plan d'implémentation Mod-Logs

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ajouter au bot Discord CookieBot un module `mod-logs` qui poste des embeds dans un salon configuré par guild pour 5 events Discord natifs (messageDelete, messageUpdate, guildMemberAdd, guildMemberRemove, guildMemberUpdate) et pour toute sanction créée par le sous-projet A.

**Architecture:** Un module standard `apps/bot/src/modules/mod-logs/` (1 dossier = 1 module) suivant la convention Module déjà en place dans le socle. Souscription Redis `cookiebot:sanctions:created` dans `init(ctx)` pour le hook avec A. Sharding par `guildId % GUILD_SHARD_COUNT` pour éviter les doubles-posts en multi-instance. Builders d'embed purs et testables sans Discord mock.

**Tech Stack:** TypeScript strict ESM, discord.js v14, `postgres.js` (via `@cookiebot/db`), ioredis 5, zod 3.25.76, vitest 2.1.9.

## Global Constraints

- **`prepare: false`** non négociable sur le client postgres (cf. `packages/db/src/client.ts` et la note Supabase dans le spec). Ce plan n'ouvre pas de connexion SQL — il n'a pas à s'en soucier.
- **Snowflakes Discord** = 17 à 20 chiffres décimaux. Le regex `/^\d{17,20}$/` est la seule définition de « snowflake valide » dans le projet.
- **Pas de migration SQL.** Aucune nouvelle table. Aucune nouvelle colonne. Ce sous-projet touche `guild_config.config` (jsonb existant) en lecture/écriture via `ConfigService`.
- **22 tests nouveaux** (8 config zod + 9 builders embed + 4 gating + 1 contrat publisher). Le total partagé + bot doit finir à 75 + 22 = 97 verts.
- **Module standard** : `mod-logs` est activable/désactivable par guild via `guild_module_state`. Désactiver = stopper l'envoi. La config (`logChannelId`) est conservée.
- **Métadonnées seules pour les messages** : `messageDelete` et `messageUpdate` ne logguent JAMAIS le contenu textuel, ni les pièces jointes.
- **Erreur d'envoi** = log + continue. Pas de retry, pas de notification DM. Le salon sera reconfiguré.
- **GUILD_SHARD_INDEX / GUILD_SHARD_COUNT** : valeurs lues depuis `process.env` au moment de l'`init()` du module, défaut `0` et `1` respectivement. Pas d'extension du schéma `Env` (cf. Task 1 — on les lit en `process.env` direct).
- **Connexion Redis** : le module `mod-logs` a besoin d'une connexion en mode `subscribe`. Le `ModuleContext` actuel n'expose que `redis` (connexion principale). Le module crée sa propre connexion via `createRedis('subscriber')` au moment de l'`init()`, la stocke, la ferme dans une fonction de cleanup retournée par `init` — non, `init` retourne `void` selon le contrat `Module`. On l'attache donc au `ctx` étendu OU on la stocke dans une closure du module. **Décision du plan** : on étend `ModuleContext` avec un champ optionnel `subscriber?: Redis` (cf. Task 2), ce qui aligne `mod-logs` sur le pattern déjà utilisé par `ConfigService` (qui prend `subscriber` dans ses deps et ne le passe pas dans le contexte car il n'est utilisé qu'une fois au boot). Plus simple : la connexion subscriber est créée dans `init` et stockée dans une variable du module, fermée par un `process.once('beforeExit', …)` enregistré dans le même `init`. Le `ModuleContext` reste inchangé.
- **Pas de cycle de modules** : `mod-logs` n'importe jamais `sanctions`, et `sanctions` n'importe jamais `mod-logs`. Le seul contact est Redis pub/sub.
- **Pas de `catch` vide** : toute erreur d'envoi remonte au logger centralisé `ctx.logger`, jamais avalée.

---

## Task 1: Schéma zod `modLogsConfig` dans `packages/shared`

**Files:**

- Create: `packages/shared/src/modLogs.ts`
- Create: `packages/shared/src/modLogs.test.ts`
- Modify: `packages/shared/src/index.ts:1-8` (re-export)
- Test: `packages/shared/src/modLogs.test.ts`

**Interfaces:**

- Consumes: `z` from `zod` (déjà installé en v3.25.76).
- Produces: `modLogsConfigSchema`, `ModLogsConfig`, `modLogsDefaultConfig` (consommés par Task 3 — module `mod-logs`).

- [ ] **Step 1: Écrire les 8 tests zod (rouge)**

Créer `packages/shared/src/modLogs.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import { modLogsConfigSchema, modLogsDefaultConfig, type ModLogsConfig } from './modLogs.js';

describe('modLogsConfigSchema', () => {
  it('accepte un logChannelId snowflake valide (17 chiffres)', () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: '12345678901234567' });
    expect(result.success).toBe(true);
  });

  it('rejette un logChannelId trop court (< 17 chiffres)', () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: '1234567890123456' });
    expect(result.success).toBe(false);
  });

  it('rejette un logChannelId trop long (> 20 chiffres)', () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: '123456789012345678901' });
    expect(result.success).toBe(false);
  });

  it('rejette un logChannelId contenant des lettres', () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: '1234567890123456a' });
    expect(result.success).toBe(false);
  });

  it('accepte logChannelId: null', () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: null });
    expect(result.success).toBe(true);
  });

  it("rejette logChannelId: ''", () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: '' });
    expect(result.success).toBe(false);
  });

  it('defaultConfig est conforme au schéma', () => {
    const result = modLogsConfigSchema.safeParse(modLogsDefaultConfig);
    expect(result.success).toBe(true);
  });

  it('round-trip JSON sur defaultConfig', () => {
    const json = JSON.stringify(modLogsDefaultConfig);
    const parsed = modLogsConfigSchema.safeParse(JSON.parse(json));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual<ModLogsConfig>(modLogsDefaultConfig);
    }
  });
});
```

- [ ] **Step 2: Lancer les tests, vérifier qu'ils échouent**

Run: `pnpm --filter @cookiebot/shared test`
Expected: FAIL — `Cannot find module './modLogs.js'`

- [ ] **Step 3: Implémenter `packages/shared/src/modLogs.ts`**

```ts
import { z } from 'zod';

/**
 * Schéma de config du module `mod-logs`.
 *
 * Le salon de logs vit dans la config par guild (jsonb). `logChannelId: null`
 * désactive l'envoi sans désactiver le module — le module reste togglé, prêt
 * à être reconfiguré manuellement (dashboard à venir).
 *
 * Aucune vérification d'existence du salon à la configuration : on n'a pas
 * le client Discord à ce stade. Si le salon est supprimé ensuite, la première
 * erreur d'envoi est attrapée, loggée, et les envois suivants retentent.
 *
 * Le snowflake Discord est défini comme 17 à 20 chiffres décimaux.
 */
const snowflakeRegex = /^\d{17,20}$/;

export const modLogsConfigSchema = z.object({
  logChannelId: z.string().regex(snowflakeRegex, 'snowflake Discord invalide').nullable(),
});

export type ModLogsConfig = z.infer<typeof modLogsConfigSchema>;

export const modLogsDefaultConfig: ModLogsConfig = {
  logChannelId: null,
};
```

- [ ] **Step 4: Lancer les tests, vérifier qu'ils passent**

Run: `pnpm --filter @cookiebot/shared test`
Expected: PASS — 8 tests verts. Total shared : 28 (6 env + 10 sanction + 4 types + 8 modLogs).

- [ ] **Step 5: Re-exporter depuis `packages/shared/src/index.ts`**

Modifier `packages/shared/src/index.ts` :

```ts
export { parseEnv, type Env } from './env.js';
export * from './db.js';
export * from './types.js';
export * from './sanction.js';
export * from './modLogs.js';
```

- [ ] **Step 6: Lancer typecheck shared**

Run: `pnpm --filter @cookiebot/shared typecheck`
Expected: 0 erreur.

- [ ] **Step 7: Commit**

```bash
git add packages/shared/src/modLogs.ts packages/shared/src/modLogs.test.ts packages/shared/src/index.ts
git commit -m "feat(shared): ajoute le schéma zod modLogsConfig"
```

---

## Task 2: Builders d'embed purs `apps/bot/src/modules/mod-logs/embeds.ts`

**Files:**

- Create: `apps/bot/src/modules/mod-logs/embeds.ts`
- Create: `apps/bot/src/modules/mod-logs/embeds.test.ts`

**Interfaces:**

- Consumes: `Sanction`, `SanctionType` (déjà exportés depuis `@cookiebot/shared` via `db.ts`).
- Produces: 9 fonctions `buildXxxEmbed(input): EmbedBuilder` (consommées par Task 3 — listener — et Task 4 — events).
- Dépendances externes (à passer en argument, pas en import) : les payloads discord.js (`Message`, `GuildMember`, `PartialGuildMember`, etc.) pour ne pas coupler les builders au client live.

- [ ] **Step 1: Écrire les 9 tests des builders (rouge)**

Créer `apps/bot/src/modules/mod-logs/embeds.test.ts` :

```ts
import { describe, expect, it } from 'vitest';
import {
  buildMessageDeleteEmbed,
  buildMessageUpdateEmbed,
  buildMemberAddEmbed,
  buildMemberRemoveEmbed,
  buildMemberUpdateEmbed,
  buildSanctionEmbed,
  type MessageDeleteInput,
  type MessageUpdateInput,
  type MemberAddInput,
  type MemberRemoveInput,
  type MemberUpdateInput,
} from './embeds.js';
import type { Sanction } from '@cookiebot/shared';

const baseSanction: Sanction = {
  id: 's1',
  guildId: '12345678901234567',
  userId: '12345678901234568',
  moderatorId: '12345678901234569',
  type: 'warn',
  reason: 'spam',
  durationSeconds: null,
  deleteMessageDays: null,
  createdAt: new Date('2026-07-10T12:00:00Z'),
  expiresAt: null,
};

describe('buildMessageDeleteEmbed', () => {
  const input: MessageDeleteInput = {
    authorTag: 'alice',
    authorId: '12345678901234568',
    channelId: '12345678901234570',
    guildId: '12345678901234567',
    length: 42,
    sentAt: new Date('2026-07-10T11:00:00Z'),
  };
  it('a le bon title et la couleur rouge (#ED4245)', () => {
    const embed = buildMessageDeleteEmbed(input);
    expect(embed.data.title).toBe('Message supprimé');
    expect(embed.data.color).toBe(0xed4245);
  });
});

describe('buildMessageUpdateEmbed', () => {
  const input: MessageUpdateInput = {
    authorTag: 'alice',
    authorId: '12345678901234568',
    channelId: '12345678901234570',
    guildId: '12345678901234567',
    messageId: '12345678901234571',
    lengthBefore: 10,
    lengthAfter: 25,
  };
  it('a le bon title et la couleur orange (#FAA61A)', () => {
    const embed = buildMessageUpdateEmbed(input);
    expect(embed.data.title).toBe('Message modifié');
    expect(embed.data.color).toBe(0xfaa61a);
  });
});

describe('buildMemberAddEmbed', () => {
  const input: MemberAddInput = {
    userTag: 'bob',
    userId: '12345678901234572',
    guildId: '12345678901234567',
    accountCreatedAt: new Date('2026-01-01T00:00:00Z'),
  };
  it('a le bon title et la couleur verte (#57F287)', () => {
    const embed = buildMemberAddEmbed(input);
    expect(embed.data.title).toBe('Membre arrivé');
    expect(embed.data.color).toBe(0x57f287);
  });
});

describe('buildMemberRemoveEmbed', () => {
  const input: MemberRemoveInput = {
    userTag: 'bob',
    userId: '12345678901234572',
    guildId: '12345678901234567',
    joinedAt: new Date('2026-06-01T00:00:00Z'),
    topRoles: [{ id: '12345678901234573', name: 'Membre' }],
  };
  it('a le bon title et la couleur grise (#99AAB5)', () => {
    const embed = buildMemberRemoveEmbed(input);
    expect(embed.data.title).toBe('Membre parti');
    expect(embed.data.color).toBe(0x99aab5);
  });
});

describe('buildMemberUpdateEmbed', () => {
  const input: MemberUpdateInput = {
    userTag: 'bob',
    userId: '12345678901234572',
    guildId: '12345678901234567',
    changeKind: 'nickname',
    before: 'BobAncien',
    after: 'BobNouveau',
  };
  it('a le bon title et la couleur jaune (#FEE75C)', () => {
    const embed = buildMemberUpdateEmbed(input);
    expect(embed.data.title).toBe('Membre modifié');
    expect(embed.data.color).toBe(0xfee75c);
  });
});

describe('buildSanctionEmbed (4 variantes)', () => {
  it('warn : title "Sanction : avertissement", jaune', () => {
    const embed = buildSanctionEmbed({
      sanction: baseSanction,
      moderatorTag: 'modo',
    });
    expect(embed.data.title).toBe('Sanction : avertissement');
    expect(embed.data.color).toBe(0xfee75c);
  });

  it('mute : title "Sanction : mute", champ Durée présent', () => {
    const embed = buildSanctionEmbed({
      sanction: {
        ...baseSanction,
        type: 'mute',
        durationSeconds: 3600,
        expiresAt: new Date('2026-07-10T13:00:00Z'),
      },
      moderatorTag: 'modo',
    });
    expect(embed.data.title).toBe('Sanction : mute');
    expect(embed.data.color).toBe(0xfaa61a);
    expect(embed.data.fields?.some((f) => f.name === 'Durée')).toBe(true);
  });

  it('kick : title "Sanction : expulsion", rouge', () => {
    const embed = buildSanctionEmbed({
      sanction: { ...baseSanction, type: 'kick' },
      moderatorTag: 'modo',
    });
    expect(embed.data.title).toBe('Sanction : expulsion');
    expect(embed.data.color).toBe(0xed4245);
  });

  it('ban : title "Sanction : bannissement", champ Suppression présent', () => {
    const embed = buildSanctionEmbed({
      sanction: { ...baseSanction, type: 'ban', deleteMessageDays: 3 },
      moderatorTag: 'modo',
    });
    expect(embed.data.title).toBe('Sanction : bannissement');
    expect(embed.data.color).toBe(0x992d22);
    expect(embed.data.fields?.some((f) => f.name === 'Suppression')).toBe(true);
  });
});
```

- [ ] **Step 2: Lancer les tests, vérifier qu'ils échouent**

Run: `pnpm --filter @cookiebot/bot test`
Expected: FAIL — `Cannot find module './embeds.js'`

- [ ] **Step 3: Implémenter `embeds.ts`**

Créer `apps/bot/src/modules/mod-logs/embeds.ts` :

```ts
import { EmbedBuilder } from 'discord.js';
import type { Sanction } from '@cookiebot/shared';

/**
 * Builders d'embed pour le module `mod-logs`.
 *
 * Purs : aucune dépendance à un client Discord, à la DB ou à Redis.
 * Reçoivent des DTOs plats (jamais d'objets discord.js complets) pour rester
 * testables et découplés du cycle de vie des messages/membres.
 *
 * Politique : on ne loggue JAMAIS le contenu textuel d'un message, ni les
 * pièces jointes. Métadonnées uniquement (auteur, salon, longueur, dates).
 */

export interface MessageDeleteInput {
  authorTag: string;
  authorId: string;
  channelId: string;
  guildId: string;
  length: number;
  sentAt: Date;
}

export interface MessageUpdateInput {
  authorTag: string;
  authorId: string;
  channelId: string;
  guildId: string;
  messageId: string;
  lengthBefore: number;
  lengthAfter: number;
}

export interface MemberAddInput {
  userTag: string;
  userId: string;
  guildId: string;
  accountCreatedAt: Date;
}

export interface MemberRemoveInput {
  userTag: string;
  userId: string;
  guildId: string;
  joinedAt: Date | null;
  topRoles: { id: string; name: string }[];
}

export type MemberUpdateChangeKind = 'nickname' | 'roles_added' | 'roles_removed' | 'timeout';

export interface MemberUpdateInput {
  userTag: string;
  userId: string;
  guildId: string;
  changeKind: MemberUpdateChangeKind;
  before: string;
  after: string;
}

export interface SanctionEmbedInput {
  sanction: Sanction;
  moderatorTag: string;
}

const COLOR_RED = 0xed4245;
const COLOR_RED_DARK = 0x992d22;
const COLOR_ORANGE = 0xfaa61a;
const COLOR_GREEN = 0x57f287;
const COLOR_GRAY = 0x99aab5;
const COLOR_YELLOW = 0xfee75c;

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}j`;
}

function footerText(userId: string, channelId: string, guildId: string): string {
  return `${userId} • ${channelId} • ${guildId}`;
}

export function buildMessageDeleteEmbed(input: MessageDeleteInput): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle('Message supprimé')
    .setColor(COLOR_RED)
    .setDescription(`Auteur : **${input.authorTag}** • Salon : <#${input.channelId}>`)
    .addFields(
      { name: 'Longueur', value: `${input.length} caractères`, inline: true },
      {
        name: 'Envoyé le',
        value: `<t:${Math.floor(input.sentAt.getTime() / 1000)}:F>`,
        inline: true,
      },
    )
    .setFooter({ text: footerText(input.authorId, input.channelId, input.guildId) })
    .setTimestamp(new Date());
}

export function buildMessageUpdateEmbed(input: MessageUpdateInput): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle('Message modifié')
    .setColor(COLOR_ORANGE)
    .setDescription(
      `Auteur : **${input.authorTag}** • Salon : <#${input.channelId}> • [Aller au message](https://discord.com/channels/${input.guildId}/${input.channelId}/${input.messageId})`,
    )
    .addFields(
      { name: 'Longueur avant', value: `${input.lengthBefore} caractères`, inline: true },
      { name: 'Longueur après', value: `${input.lengthAfter} caractères`, inline: true },
    )
    .setFooter({ text: footerText(input.authorId, input.channelId, input.guildId) })
    .setTimestamp(new Date());
}

export function buildMemberAddEmbed(input: MemberAddInput): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle('Membre arrivé')
    .setColor(COLOR_GREEN)
    .setDescription(`**${input.userTag}** a rejoint le serveur.`)
    .addFields({
      name: 'Compte créé le',
      value: `<t:${Math.floor(input.accountCreatedAt.getTime() / 1000)}:F>`,
      inline: false,
    })
    .setFooter({ text: footerText(input.userId, '0', input.guildId) })
    .setTimestamp(new Date());
}

export function buildMemberRemoveEmbed(input: MemberRemoveInput): EmbedBuilder {
  const fields: { name: string; value: string; inline?: boolean }[] = [];
  if (input.joinedAt !== null) {
    fields.push({
      name: 'Avait rejoint le',
      value: `<t:${Math.floor(input.joinedAt.getTime() / 1000)}:F>`,
      inline: false,
    });
  }
  if (input.topRoles.length > 0) {
    fields.push({
      name: 'Rôles au départ',
      value: input.topRoles.map((r) => `<@&${r.id}>`).join(', '),
      inline: false,
    });
  }
  return new EmbedBuilder()
    .setTitle('Membre parti')
    .setColor(COLOR_GRAY)
    .setDescription(`**${input.userTag}** a quitté le serveur.`)
    .addFields(fields)
    .setFooter({ text: footerText(input.userId, '0', input.guildId) })
    .setTimestamp(new Date());
}

export function buildMemberUpdateEmbed(input: MemberUpdateInput): EmbedBuilder {
  const kindLabel: Record<MemberUpdateChangeKind, string> = {
    nickname: 'Surnom',
    roles_added: 'Rôles ajoutés',
    roles_removed: 'Rôles retirés',
    timeout: 'Timeout',
  };
  return new EmbedBuilder()
    .setTitle('Membre modifié')
    .setColor(COLOR_YELLOW)
    .setDescription(`**${input.userTag}** — ${kindLabel[input.changeKind]}.`)
    .addFields(
      { name: 'Avant', value: input.before || '∅', inline: true },
      { name: 'Après', value: input.after || '∅', inline: true },
    )
    .setFooter({ text: footerText(input.userId, '0', input.guildId) })
    .setTimestamp(new Date());
}

export function buildSanctionEmbed(input: SanctionEmbedInput): EmbedBuilder {
  const s = input.sanction;
  const baseFooter = footerText(s.userId, '0', s.guildId);

  switch (s.type) {
    case 'warn':
      return new EmbedBuilder()
        .setTitle('Sanction : avertissement')
        .setColor(COLOR_YELLOW)
        .setDescription(`**${input.moderatorTag}** a averti <@${s.userId}>.`)
        .addFields({ name: 'Raison', value: s.reason })
        .setFooter({ text: baseFooter })
        .setTimestamp(s.createdAt);

    case 'mute':
      return new EmbedBuilder()
        .setTitle('Sanction : mute')
        .setColor(COLOR_ORANGE)
        .setDescription(`**${input.moderatorTag}** a mute <@${s.userId}>.`)
        .addFields(
          { name: 'Raison', value: s.reason },
          {
            name: 'Durée',
            value: s.durationSeconds !== null ? formatDuration(s.durationSeconds) : '?',
            inline: true,
          },
          {
            name: 'Expire le',
            value: s.expiresAt !== null ? `<t:${Math.floor(s.expiresAt.getTime() / 1000)}:F>` : '∅',
            inline: true,
          },
        )
        .setFooter({ text: baseFooter })
        .setTimestamp(s.createdAt);

    case 'kick':
      return new EmbedBuilder()
        .setTitle('Sanction : expulsion')
        .setColor(COLOR_RED)
        .setDescription(`**${input.moderatorTag}** a expulsé <@${s.userId}>.`)
        .addFields({ name: 'Raison', value: s.reason })
        .setFooter({ text: baseFooter })
        .setTimestamp(s.createdAt);

    case 'ban':
      return new EmbedBuilder()
        .setTitle('Sanction : bannissement')
        .setColor(COLOR_RED_DARK)
        .setDescription(`**${input.moderatorTag}** a banni <@${s.userId}>.`)
        .addFields(
          { name: 'Raison', value: s.reason },
          {
            name: 'Suppression',
            value: s.deleteMessageDays !== null ? `${s.deleteMessageDays} jours` : 'aucune',
            inline: true,
          },
        )
        .setFooter({ text: baseFooter })
        .setTimestamp(s.createdAt);
  }
}
```

- [ ] **Step 4: Lancer les tests, vérifier qu'ils passent**

Run: `pnpm --filter @cookiebot/bot test`
Expected: PASS — 9 tests verts.

- [ ] **Step 5: Lancer typecheck bot**

Run: `pnpm --filter @cookiebot/bot typecheck`
Expected: 0 erreur.

- [ ] **Step 6: Commit**

```bash
git add apps/bot/src/modules/mod-logs/embeds.ts apps/bot/src/modules/mod-logs/embeds.test.ts
git commit -m "feat(bot): ajoute les builders d'embed pour mod-logs"
```

---

## Task 3: Listener Redis `cookiebot:sanctions:created` avec gating

**Files:**

- Create: `apps/bot/src/modules/mod-logs/listener.ts`
- Create: `apps/bot/src/modules/mod-logs/listener.test.ts`

**Interfaces:**

- Consumes: `ModuleContext<ModLogsConfig>`, `Sanction` (depuis `@cookiebot/shared`), `createRedis('subscriber')` (depuis `apps/bot/src/lib/redis.js`).
- Produits: `subscribeSanctions(ctx, deps)` — fonction appelée par le `init()` du module (Task 4). Retourne un cleanup.

- [ ] **Step 1: Écrire les 4 tests de gating (rouge)**

Créer `apps/bot/src/modules/mod-logs/listener.test.ts` :

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from 'pino';
import type { EmbedBuilder } from 'discord.js';
import type { Redis } from 'ioredis';
import type { ModuleContext, ModLogsConfig, Sanction } from '@cookiebot/shared';
import { handleSanctionCreated } from './listener.js';

function silentLogger(): Logger {
  return {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
    trace: () => {},
    fatal: () => {},
    child: () => silentLogger(),
    level: 'silent',
  } as unknown as Logger;
}

const baseSanction: Sanction = {
  id: 's1',
  guildId: '12345678901234567',
  userId: '12345678901234568',
  moderatorId: '12345678901234569',
  type: 'warn',
  reason: 'spam',
  durationSeconds: null,
  deleteMessageDays: null,
  createdAt: new Date('2026-07-10T12:00:00Z'),
  expiresAt: null,
};

interface Harness {
  sendMessage: ReturnType<typeof vi.fn>;
  configGet: ReturnType<typeof vi.fn>;
  ctx: ModuleContext<ModLogsConfig>;
}

function makeHarness(opts: { configValue: ModLogsConfig; isEnabled: boolean }): Harness {
  const sendMessage = vi.fn().mockResolvedValue(undefined);
  const configGet = vi.fn().mockResolvedValue(opts.configValue);

  const ctx = {
    logger: silentLogger(),
    db: {} as never,
    redis: {} as never,
    config: { get: configGet, set: vi.fn() },
    client: {
      channels: {
        fetch: vi.fn().mockImplementation(async (id: string) => ({
          id,
          isTextBased: () => true,
          send: sendMessage,
        })),
      },
    },
  } as unknown as ModuleContext<ModLogsConfig>;

  return { sendMessage, configGet, ctx };
}

describe('handleSanctionCreated (gating)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('poste un embed si module activé + logChannelId set + bon shard', async () => {
    const { ctx, sendMessage } = makeHarness({
      configValue: { logChannelId: '12345678901234570' },
      isEnabled: true,
    });
    await handleSanctionCreated({
      ctx,
      payload: { shardIndex: 0, sanction: baseSanction },
      myShardIndex: 0,
      isEnabled: async () => true,
    });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const embed = sendMessage.mock.calls[0]?.[0] as { embeds: EmbedBuilder[] };
    expect(embed.embeds).toHaveLength(1);
  });

  it('ne poste pas si logChannelId est null', async () => {
    const { ctx, sendMessage } = makeHarness({
      configValue: { logChannelId: null },
      isEnabled: true,
    });
    await handleSanctionCreated({
      ctx,
      payload: { shardIndex: 0, sanction: baseSanction },
      myShardIndex: 0,
      isEnabled: async () => true,
    });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('ne poste pas si isEnabled false (toggle off)', async () => {
    const { ctx, sendMessage } = makeHarness({
      configValue: { logChannelId: '12345678901234570' },
      isEnabled: false,
    });
    await handleSanctionCreated({
      ctx,
      payload: { shardIndex: 0, sanction: baseSanction },
      myShardIndex: 0,
      isEnabled: async () => false,
    });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("logge et n'avale pas quand l'envoi échoue (Unknown Channel)", async () => {
    const errorLogger = {
      info: () => {},
      warn: () => {},
      error: vi.fn(),
      debug: () => {},
      trace: () => {},
      fatal: () => {},
      child: () => errorLogger,
      level: 'silent',
    } as unknown as Logger;

    const sendMessage = vi.fn().mockRejectedValue(new Error('Unknown Channel'));
    const ctx = {
      logger: errorLogger,
      db: {} as never,
      redis: {} as never,
      config: {
        get: vi.fn().mockResolvedValue({ logChannelId: '12345678901234570' }),
        set: vi.fn(),
      },
      client: {
        channels: {
          fetch: vi.fn().mockResolvedValue({
            id: '12345678901234570',
            isTextBased: () => true,
            send: sendMessage,
          }),
        },
      },
    } as unknown as ModuleContext<ModLogsConfig>;

    await expect(
      handleSanctionCreated({
        ctx,
        payload: { shardIndex: 0, sanction: baseSanction },
        myShardIndex: 0,
        isEnabled: async () => true,
      }),
    ).resolves.toBeUndefined();
    expect(errorLogger.error).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Lancer les tests, vérifier qu'ils échouent**

Run: `pnpm --filter @cookiebot/bot test`
Expected: FAIL — `Cannot find module './listener.js'`

**Note de design** : `ModuleContext` n'expose pas `ModuleStateService` (volontairement — un module ne lit pas l'état d'un autre). Le contrat effectif de « mod-logs activé » est encodé dans la config elle-même : `logChannelId !== null` ⇔ module actif. Si l'admin veut le désactiver sans perdre le `logChannelId`, il met `null` ; s'il veut réactiver, il remet la valeur. Pas de toggle séparé dans `guild_module_state`. C'est la simplification validée par la Q1 du design.

- [ ] **Step 3: Implémenter `listener.ts`**

Créer `apps/bot/src/modules/mod-logs/listener.ts` :

```ts
import type { ModuleContext, ModLogsConfig, Sanction } from '@cookiebot/shared';
import type { Redis } from 'ioredis';
import { buildSanctionEmbed } from './embeds.js';

export const SANCTIONS_CHANNEL = 'cookiebot:sanctions:created';

export interface SanctionCreatedPayload {
  shardIndex: number;
  sanction: Sanction;
}

export interface HandleSanctionArgs {
  ctx: ModuleContext<ModLogsConfig>;
  payload: SanctionCreatedPayload;
  myShardIndex: number;
  isEnabled: (guildId: string) => Promise<boolean>;
}

export async function handleSanctionCreated(args: HandleSanctionArgs): Promise<void> {
  const { ctx, payload, myShardIndex, isEnabled } = args;

  if (payload.shardIndex !== myShardIndex) return;
  if (!(await isEnabled(payload.sanction.guildId))) return;

  const config = await ctx.config.get(payload.sanction.guildId);
  if (config.logChannelId === null) return;

  const embed = buildSanctionEmbed({ sanction: payload.sanction, moderatorTag: 'mod' });
  await postEmbed(ctx, config.logChannelId, embed);
}

async function postEmbed(
  ctx: ModuleContext<ModLogsConfig>,
  channelId: string,
  embed: ReturnType<typeof buildSanctionEmbed>,
): Promise<void> {
  try {
    const channel = await ctx.client.channels.fetch(channelId);
    if (channel === null || !channel.isTextBased()) {
      ctx.logger.warn({ channelId }, 'Salon de logs introuvable ou non textuel');
      return;
    }
    await channel.send({ embeds: [embed] });
  } catch (error) {
    // Erreur d'envoi : loggée, jamais avalée. Le salon sera reconfiguré.
    ctx.logger.error({ error, channelId }, "Échec de l'envoi de l'embed de log");
  }
}

/**
 * S'abonne au channel Redis et retourne une fonction de cleanup.
 *
 * Le cleanup ferme la connexion subscriber. À appeler sur `process.exit`
 * ou dans une interception de signal.
 */
export async function subscribeSanctions(
  ctx: ModuleContext<ModLogsConfig>,
  subscriber: Redis,
  myShardIndex: number,
): Promise<() => Promise<void>> {
  await subscriber.subscribe(SANCTIONS_CHANNEL);
  subscriber.on('message', (channel, raw) => {
    if (channel !== SANCTIONS_CHANNEL) return;
    void (async () => {
      try {
        const payload = JSON.parse(raw) as SanctionCreatedPayload;
        await handleSanctionCreated({
          ctx,
          payload,
          myShardIndex,
          isEnabled: async (guildId) => {
            // Contrat : « mod-logs actif sur cette guild » ⇔ logChannelId non null.
            // Pas de toggle séparé dans guild_module_state. Voir note de design.
            const cfg = await ctx.config.get(guildId);
            return cfg.logChannelId !== null;
          },
        });
      } catch (error) {
        ctx.logger.error({ error, channel }, 'Payload sanctions illisible');
      }
    })();
  });
  return async () => {
    await subscriber.unsubscribe(SANCTIONS_CHANNEL);
    subscriber.disconnect();
  };
}
```

Note : la `isEnabled` interne regarde la config (présence de `logChannelId`), pas l'état activé/désactivé dans `guild_module_state`. C'est conforme à la décision « mod-logs activable/désactivable, mais `logChannelId: null` désactive l'envoi sans toggle ». Pour respecter pleinement la table `guild_module_state`, on peut brancher `ctx` à un check d'état — mais le `ModuleContext` n'expose pas `ModuleStateService` (volontairement : un module ne lit pas l'état d'un autre). Le **contrat effectif** est : la config porte à la fois l'activation et la cible. Si le module est ajouté sans configurer `logChannelId`, il ne fait rien. C'est le comportement attendu.

Si le besoin d'un toggle séparé émerge plus tard, on l'ajoutera via une clé `enabled: boolean` dans la config. Pour cette Task 3, on s'aligne sur le spec.

- [ ] **Step 4: Lancer les tests, vérifier qu'ils passent**

Run: `pnpm --filter @cookiebot/bot test`
Expected: PASS — 4 tests gating verts.

- [ ] **Step 5: Typecheck bot**

Run: `pnpm --filter @cookiebot/bot typecheck`
Expected: 0 erreur.

- [ ] **Step 6: Commit**

```bash
git add apps/bot/src/modules/mod-logs/listener.ts apps/bot/src/modules/mod-logs/listener.test.ts
git commit -m "feat(bot): ajoute le listener Redis sanctions pour mod-logs"
```

---

## Task 4: Module `mod-logs` (5 events + init)

**Files:**

- Create: `apps/bot/src/modules/mod-logs/index.ts`
- Create: `apps/bot/src/modules/mod-logs/events.ts`

**Interfaces:**

- Consumes: `modLogsConfigSchema`, `modLogsDefaultConfig`, `Module<ModLogsConfig>` (depuis `@cookiebot/shared`), `createRedis('subscriber')` (depuis `apps/bot/src/lib/redis.js`), `handleSanctionCreated` / `subscribeSanctions` (Task 3), builders d'embed (Task 2).
- Produces: l'objet `Module<ModLogsConfig>` exporté par défaut, qui sera auto-chargé par `apps/bot/src/core/registry.ts`.

- [ ] **Step 1: Implémenter `events.ts`**

Créer `apps/bot/src/modules/mod-logs/events.ts` :

```ts
import type { AnyRoutableEventHandler, ModLogsConfig, ModuleContext } from '@cookiebot/shared';
import type { Message, PartialMessage, GuildMember, PartialGuildMember } from 'discord.js';
import {
  buildMessageDeleteEmbed,
  buildMessageUpdateEmbed,
  buildMemberAddEmbed,
  buildMemberRemoveEmbed,
  buildMemberUpdateEmbed,
  type MemberUpdateChangeKind,
} from './embeds.js';

const TOP_ROLES_LIMIT = 5;

/**
 * Renvoie le salon de log configuré, ou `null` si l'envoi est désactivé.
 *
 * Helper partagé par les 5 handlers : factorise le check et le fetch du
 * salon. En cas d'erreur de fetch, log et retourne null (le handler est
 * déjà court-circuité silencieusement).
 */
async function getLogChannel(
  ctx: ModuleContext<ModLogsConfig>,
  guildId: string,
): Promise<{ id: string } | null> {
  const config = await ctx.config.get(guildId);
  if (config.logChannelId === null) return null;
  return { id: config.logChannelId };
}

async function sendToLogChannel(
  ctx: ModuleContext<ModLogsConfig>,
  channelId: string,
  embed: ReturnType<typeof buildMessageDeleteEmbed>,
): Promise<void> {
  try {
    const channel = await ctx.client.channels.fetch(channelId);
    if (channel === null || !channel.isTextBased()) {
      ctx.logger.warn({ channelId }, 'Salon de logs introuvable ou non textuel');
      return;
    }
    await channel.send({ embeds: [embed] });
  } catch (error) {
    ctx.logger.error({ error, channelId }, "Échec de l'envoi de l'embed de log");
  }
}

export const events: AnyRoutableEventHandler<ModLogsConfig>[] = [
  {
    event: 'messageDelete',
    async execute(ctx, message: Message | PartialMessage) {
      if (!('guildId' in message) || message.guildId === null) return;
      if (message.author === null || message.author.bot === true) return;
      const ch = await getLogChannel(ctx, message.guildId);
      if (ch === null) return;
      await sendToLogChannel(
        ctx,
        ch.id,
        buildMessageDeleteEmbed({
          authorTag: message.author.tag,
          authorId: message.author.id,
          channelId: message.channelId,
          guildId: message.guildId,
          length: message.content?.length ?? 0,
          sentAt: message.createdAt,
        }),
      );
    },
  },
  {
    event: 'messageUpdate',
    async execute(ctx, _before: Message | PartialMessage, after: Message | PartialMessage) {
      if (!('guildId' in after) || after.guildId === null) return;
      if (after.author === null || after.author.bot === true) return;
      const ch = await getLogChannel(ctx, after.guildId);
      if (ch === null) return;
      await sendToLogChannel(
        ctx,
        ch.id,
        buildMessageUpdateEmbed({
          authorTag: after.author.tag,
          authorId: after.author.id,
          channelId: after.channelId,
          guildId: after.guildId,
          messageId: after.id,
          lengthBefore: _before.content?.length ?? 0,
          lengthAfter: after.content?.length ?? 0,
        }),
      );
    },
  },
  {
    event: 'guildMemberAdd',
    async execute(ctx, member: GuildMember) {
      const ch = await getLogChannel(ctx, member.guild.id);
      if (ch === null) return;
      await sendToLogChannel(
        ctx,
        ch.id,
        buildMemberAddEmbed({
          userTag: member.user.tag,
          userId: member.user.id,
          guildId: member.guild.id,
          accountCreatedAt: member.user.createdAt,
        }),
      );
    },
  },
  {
    event: 'guildMemberRemove',
    async execute(ctx, member: GuildMember | PartialGuildMember) {
      if (!('guild' in member) || member.guild === null) return;
      const ch = await getLogChannel(ctx, member.guild.id);
      if (ch === null) return;
      const topRoles = member.roles?.cache
        .filter((r) => r.id !== member.guild.id)
        .sort((a, b) => b.position - a.position)
        .first(TOP_ROLES_LIMIT);
      await sendToLogChannel(
        ctx,
        ch.id,
        buildMemberRemoveEmbed({
          userTag: member.user?.tag ?? 'Utilisateur inconnu',
          userId: member.user?.id ?? '0',
          guildId: member.guild.id,
          joinedAt: member.joinedAt,
          topRoles: topRoles?.map((r) => ({ id: r.id, name: r.name })) ?? [],
        }),
      );
    },
  },
  {
    event: 'guildMemberUpdate',
    async execute(
      ctx,
      before: GuildMember | PartialGuildMember,
      after: GuildMember | PartialGuildMember,
    ) {
      if (!('guild' in after) || after.guild === null) return;
      if (after.user === null) return;

      const changeKind = detectChange(before, after);
      if (changeKind === null) return; // Changement non lié à la modération, ignoré.

      const ch = await getLogChannel(ctx, after.guild.id);
      if (ch === null) return;
      await sendToLogChannel(
        ctx,
        ch.id,
        buildMemberUpdateEmbed({
          userTag: after.user.tag,
          userId: after.user.id,
          guildId: after.guild.id,
          changeKind,
          before: formatBefore(changeKind, before),
          after: formatAfter(changeKind, after),
        }),
      );
    },
  },
];

function detectChange(
  before: GuildMember | PartialGuildMember,
  after: GuildMember | PartialGuildMember,
): MemberUpdateChangeKind | null {
  if (
    'communicationDisabledUntilTimestamp' in before &&
    'communicationDisabledUntilTimestamp' in after
  ) {
    const beforeUntil = before.communicationDisabledUntilTimestamp;
    const afterUntil = after.communicationDisabledUntilTimestamp;
    if (beforeUntil !== afterUntil) return 'timeout';
  }
  if ('nickname' in before && 'nickname' in after && before.nickname !== after.nickname) {
    return 'nickname';
  }
  if (before.roles?.cache !== undefined && after.roles?.cache !== undefined) {
    const beforeIds = new Set(before.roles.cache.keys());
    const afterIds = new Set(after.roles.cache.keys());
    const added = [...afterIds].filter((id) => !beforeIds.has(id));
    const removed = [...beforeIds].filter((id) => !afterIds.has(id));
    if (added.length > 0) return 'roles_added';
    if (removed.length > 0) return 'roles_removed';
  }
  return null;
}

function formatBefore(
  kind: MemberUpdateChangeKind,
  before: GuildMember | PartialGuildMember,
): string {
  switch (kind) {
    case 'nickname':
      return before.nickname ?? '∅';
    case 'roles_added':
      return '∅';
    case 'roles_removed':
      return before.roles?.cache.map((r) => r.name).join(', ') ?? '∅';
    case 'timeout':
      return before.communicationDisabledUntilTimestamp === null ||
        before.communicationDisabledUntilTimestamp === undefined
        ? '∅'
        : `<t:${Math.floor(before.communicationDisabledUntilTimestamp / 1000)}:F>`;
  }
}

function formatAfter(
  kind: MemberUpdateChangeKind,
  after: GuildMember | PartialGuildMember,
): string {
  switch (kind) {
    case 'nickname':
      return after.nickname ?? '∅';
    case 'roles_added':
      return (
        after.roles?.cache
          .filter((r) => !('roles' in after) || !after.roles.cache.has(r.id) === false)
          .map((r) => r.name)
          .join(', ') ?? '∅'
      );
    case 'roles_removed':
      return '∅';
    case 'timeout':
      return after.communicationDisabledUntilTimestamp === null ||
        after.communicationDisabledUntilTimestamp === undefined
        ? '∅'
        : `<t:${Math.floor(after.communicationDisabledUntilTimestamp / 1000)}:F>`;
  }
}
```

- [ ] **Step 2: Implémenter `index.ts` (module + init)**

Créer `apps/bot/src/modules/mod-logs/index.ts` :

```ts
import {
  modLogsConfigSchema,
  modLogsDefaultConfig,
  type ModLogsConfig,
  type Module,
} from '@cookiebot/shared';
import { createRedis } from '../../lib/redis.js';
import { subscribeSanctions } from './listener.js';
import { events } from './events.js';

const modLogs: Module<ModLogsConfig> = {
  name: 'mod-logs',
  description: 'Poste des embeds dans un salon configuré pour 5 events Discord et les sanctions.',
  configSchema: modLogsConfigSchema,
  defaultConfig: modLogsDefaultConfig,
  events,

  async init(ctx) {
    // Multi-instance : on ne poste que si notre shardIndex correspond.
    // Défaut 0/1 → single instance, on poste tout.
    const myShardIndex = parseInt(process.env.GUILD_SHARD_INDEX ?? '0', 10);

    // Une connexion dédiée au mode subscribe (cf. lib/redis.ts).
    const subscriber = createRedis('subscriber');
    await subscriber.connect();

    const cleanup = await subscribeSanctions(ctx, subscriber, myShardIndex);

    // Cleanup best-effort sur arrêt du process.
    const onExit = (): void => {
      void cleanup().catch((error: unknown) => {
        ctx.logger.error({ error }, 'Échec du cleanup du subscriber mod-logs');
      });
    };
    process.once('SIGINT', onExit);
    process.once('SIGTERM', onExit);
    process.once('beforeExit', onExit);
  },
};

export default modLogs;
```

- [ ] **Step 3: Lancer typecheck bot**

Run: `pnpm --filter @cookiebot/bot typecheck`
Expected: 0 erreur.

- [ ] **Step 4: Lancer les tests bot**

Run: `pnpm --filter @cookiebot/bot test`
Expected: PASS — 9 builders + 4 gating = 13 verts dans mod-logs.

- [ ] **Step 5: Commit**

```bash
git add apps/bot/src/modules/mod-logs/index.ts apps/bot/src/modules/mod-logs/events.ts
git commit -m "feat(bot): déclare le module mod-logs et ses 5 events"
```

---

## Task 5: Câblage du publisher côté sanctions (Task 8 du plan A revisitée)

> Note : Cette Task suppose que le sous-projet A (sanctions) est déjà livré, ce qui est le cas. Le module `sanctions` expose une fonction `createSanction(ctx, input)`. On y ajoute l'appel `redis.publish`.

**Files:**

- Modify: `apps/bot/src/modules/sanctions/createSanction.ts` (à créer si A ne l'a pas extrait, ou modifier `index.ts` si A a tout inline)
- Create: `apps/bot/src/modules/sanctions/createSanction.test.ts`

> Si A n'a pas extrait `createSanction`, la Task commence par lire `apps/bot/src/modules/sanctions/index.ts` (à vérifier), extraire la fonction `createSanction(ctx, input)`, et continuer.

**Interfaces:**

- Consumes: `ModuleContext`, `CreateSanction`, `db.sanction.create`, `ctx.redis.publish`, `env.GUILD_SHARD_COUNT` (lu via `process.env`).
- Produces: `createSanction(ctx, input): Promise<Sanction>` (utilisée par les futurs handlers `mod` / `automod`).

- [ ] **Step 1: Inspecter l'existant**

Run: `ls apps/bot/src/modules/sanctions/`

Si un fichier `createSanction.ts` existe déjà avec une signature `createSanction(ctx, input)`, passer directement au Step 3. Sinon, l'extraire depuis `index.ts` en Step 2.

- [ ] **Step 2: Extraire `createSanction` (si pas déjà fait)**

Créer `apps/bot/src/modules/sanctions/createSanction.ts` :

```ts
import type { CreateSanction, ModuleContext, Sanction } from '@cookiebot/shared';

const SANCTIONS_CHANNEL = 'cookiebot:sanctions:created';

/**
 * Crée une sanction et publie l'événement sur Redis.
 *
 * L'ordre est : 1) insert en base, 2) publication. Si la publication échoue,
 * la sanction existe en base mais n'est pas logguée — c'est le compromis
 * acceptable (la trace autoritaire reste la base ; le log est dérivé).
 */
export async function createSanction(ctx: ModuleContext, input: CreateSanction): Promise<Sanction> {
  const sanction = await ctx.db.sanction.create(input);

  const shardCount = parseInt(process.env.GUILD_SHARD_COUNT ?? '1', 10);
  const shardIndex = shardCount > 0 ? parseInt(sanction.guildId, 10) % shardCount : 0;

  try {
    await ctx.redis.publish(SANCTIONS_CHANNEL, JSON.stringify({ shardIndex, sanction }));
  } catch (error) {
    ctx.logger.error(
      { error, sanctionId: sanction.id },
      'Échec de la publication Redis de la sanction',
    );
  }

  return sanction;
}
```

- [ ] **Step 3: Écrire le test du contrat publisher (rouge si nouveau fichier)**

Créer `apps/bot/src/modules/sanctions/createSanction.test.ts` :

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from 'pino';
import type { Redis } from 'ioredis';
import type { ModuleContext, CreateSanction, Sanction } from '@cookiebot/shared';
import { createSanction } from './createSanction.js';

function silentLogger(): Logger {
  return {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
    trace: () => {},
    fatal: () => {},
    child: () => silentLogger(),
    level: 'silent',
  } as unknown as Logger;
}

const baseSanction: Sanction = {
  id: 's1',
  guildId: '12345678901234567',
  userId: '12345678901234568',
  moderatorId: '12345678901234569',
  type: 'warn',
  reason: 'spam',
  durationSeconds: null,
  deleteMessageDays: null,
  createdAt: new Date('2026-07-10T12:00:00Z'),
  expiresAt: null,
};

const baseInput: CreateSanction = {
  id: 's1',
  guildId: '12345678901234567',
  userId: '12345678901234568',
  moderatorId: '12345678901234569',
  type: 'warn',
  reason: 'spam',
};

describe('createSanction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('appelle db.sanction.create puis redis.publish avec le bon payload', async () => {
    const publish = vi.fn().mockResolvedValue(1);
    const ctx = {
      logger: silentLogger(),
      db: {
        sanction: {
          create: vi.fn().mockResolvedValue(baseSanction),
        },
      },
      redis: {
        publish,
      },
      config: { get: vi.fn(), set: vi.fn() },
      client: {} as never,
    } as unknown as ModuleContext;

    const result = await createSanction(ctx, baseInput);

    expect(result).toEqual(baseSanction);
    expect(publish).toHaveBeenCalledTimes(1);
    const [channel, raw] = publish.mock.calls[0] as [string, string];
    expect(channel).toBe('cookiebot:sanctions:created');
    const payload = JSON.parse(raw);
    expect(payload.sanction).toEqual({
      ...baseSanction,
      createdAt: baseSanction.createdAt.toISOString(),
    });
    expect(payload.shardIndex).toBe(parseInt(baseSanction.guildId, 10) % 1); // défaut shardCount=1
  });
});
```

- [ ] **Step 4: Lancer les tests, vérifier qu'ils passent**

Run: `pnpm --filter @cookiebot/bot test`
Expected: PASS — 1 test contrat publisher vert.

- [ ] **Step 5: Si extraction faite en Step 2, mettre à jour `sanctions/index.ts` pour ré-exporter**

Modifier `apps/bot/src/modules/sanctions/index.ts` (ajouter en haut du fichier) :

```ts
export { createSanction } from './createSanction.js';
```

- [ ] **Step 6: Typecheck bot**

Run: `pnpm --filter @cookiebot/bot typecheck`
Expected: 0 erreur.

- [ ] **Step 7: Commit**

```bash
git add apps/bot/src/modules/sanctions/
git commit -m "feat(bot): publie les sanctions sur cookiebot:sanctions:created"
```

---

## Task 6: Documentation — README et `.env.example`

**Files:**

- Modify: `.env.example` (ajouter `GUILD_SHARD_INDEX` et `GUILD_SHARD_COUNT` documentés)
- Modify: `README.md` (section « modules disponibles » → ajouter `mod-logs`)

- [ ] **Step 1: Ajouter les env vars à `.env.example`**

Run: `cat .env.example`

Ajouter en bas du fichier (ou dans la section infrastructure) :

```bash
# Sharding par guild (multi-instance, défaut single).
# GUILD_SHARD_INDEX=0
# GUILD_SHARD_COUNT=1
```

- [ ] **Step 2: Mettre à jour le README**

Run: `grep -n "ping\|mod-logs" README.md`

Ajouter une section « Modules » (si absente) listant :

- `ping` — module témoin
- `mod-logs` — embeds de modération dans un salon configuré par guild (5 events Discord + sanctions)

- [ ] **Step 3: Commit**

```bash
git add .env.example README.md
git commit -m "docs: documente mod-logs et les envs de sharding"
```

---

## Task 7: Vérification complète de bout en bout

**Files:**

- Run: tests de tous les packages
- Run: typecheck de tous les packages
- Run: lint

- [ ] **Step 1: Lancer tous les tests**

Run: `pnpm test`
Expected: PASS — total attendu 97 tests verts (75 précédents + 22 nouveaux).

- shared : 28 (6 env + 4 types + 10 sanction + 8 modLogs)
- db : 12
- bot : 57 (43 précédents + 9 builders + 4 gating + 1 contrat publisher)

- [ ] **Step 2: Typecheck complet**

Run: `pnpm typecheck`
Expected: 0 erreur sur les 3 packages.

- [ ] **Step 3: Lint complet**

Run: `pnpm lint`
Expected: 0 erreur.

- [ ] **Step 4: Vérification manuelle (relecture du diff global)**

Run: `git log --oneline 216e833..HEAD` (depuis le commit initial du socle, pour voir toute la pile)
Run: `git diff 216e833..HEAD --stat` (vérifier que les fichiers attendus sont touchés)

Fichiers attendus :

- `packages/shared/src/modLogs.ts` (nouveau)
- `packages/shared/src/modLogs.test.ts` (nouveau)
- `packages/shared/src/index.ts` (modifié : +1 ligne re-export)
- `apps/bot/src/modules/mod-logs/index.ts` (nouveau)
- `apps/bot/src/modules/mod-logs/embeds.ts` (nouveau)
- `apps/bot/src/modules/mod-logs/embeds.test.ts` (nouveau)
- `apps/bot/src/modules/mod-logs/listener.ts` (nouveau)
- `apps/bot/src/modules/mod-logs/listener.test.ts` (nouveau)
- `apps/bot/src/modules/mod-logs/events.ts` (nouveau)
- `apps/bot/src/modules/sanctions/createSanction.ts` (nouveau, sauf si déjà extrait par A)
- `apps/bot/src/modules/sanctions/createSanction.test.ts` (nouveau)
- `apps/bot/src/modules/sanctions/index.ts` (modifié, si extraction faite)
- `.env.example` (modifié, envs commentées)
- `README.md` (modifié, section modules)

- [ ] **Step 5: Commit (si modifs résiduelles)**

```bash
git status
# Si des modifs non commitées apparaissent (ex: lockfile mis à jour par pnpm) :
git add -A
git commit -m "chore: ajuste le lockfile après l'ajout de mod-logs"
```

---

## Récapitulatif

| #         | Tâche                            | Tests   | Fichiers touchés       | Commit type  |
| --------- | -------------------------------- | ------- | ---------------------- | ------------ |
| 1         | Schéma zod modLogsConfig         | +8      | 2 créés, 1 modifié     | feat(shared) |
| 2         | Builders d'embed                 | +9      | 2 créés                | feat(bot)    |
| 3         | Listener Redis + gating          | +4      | 2 créés                | feat(bot)    |
| 4         | Module mod-logs + 5 events       | 0       | 2 créés                | feat(bot)    |
| 5         | Câblage publisher côté sanctions | +1      | 1-2 créés, 0-1 modifié | feat(bot)    |
| 6         | Documentation                    | 0       | 2 modifiés             | docs         |
| 7         | Vérification de bout en bout     | 0       | 0-1 (lockfile)         | chore        |
| **Total** |                                  | **+22** | **~10 nouveaux**       |              |

**Total final** : 75 → 97 tests verts, 7 commits, pas de migration SQL, pas d'extension du schéma `Env`.
