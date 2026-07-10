// apps/bot/src/modules/automod/index.ts
import type { Module, ModuleContext } from '@cookiebot/shared';
import type { z } from 'zod';
import { Events, type Message, type PartialMessage, type GuildMember } from 'discord.js';
import { automodConfigSchema, automodDefaultConfig, type AutomodConfig } from './config.js';
import { RuleEngine } from './engine.js';
import { applyActions } from './actions/apply.js';
import { ALL_RULES } from './rules/registry.js';
import { automodCommand } from './commands/automod.js';

// Le schéma utilise des `.default({})` imbriqués : le type Input (avant
// application des défauts) est partiel, le type Output (après) est complet.
// `Module<TConfig>.configSchema: z.ZodType<TConfig>` exige que les deux
// soient identiques. On caste explicitement : à l'usage, le `defaultConfig`
// et les `ctx.config.set(guildId, patch)` ne passent que des objets
// déjà conformes (patches typés via le ctx).
const typedSchema: z.ZodType<AutomodConfig> = automodConfigSchema as unknown as z.ZodType<AutomodConfig>;

const automod: Module<AutomodConfig> = {
  name: 'automod',
  description: 'Modération automatique : anti-spam, anti-scam, ghost-ping.',
  configSchema: typedSchema,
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
    // `init` est `async` au contrat Module, mais l'enregistrement des
    // listeners ne fait pas d'I/O. On force le retour d'une Promise
    // résolue pour silencer `@typescript-eslint/require-await`.
    await Promise.resolve();
  },
};

export default automod;
