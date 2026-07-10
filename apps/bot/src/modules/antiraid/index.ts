// apps/bot/src/modules/antiraid/index.ts
import { randomUUID } from 'node:crypto';
import type { GuildMember, Interaction } from 'discord.js';
import {
  ANTIRAID_DETECTED_CHANNEL,
  serializeAntiraidDetected,
  shardIndexForGuild,
  type AnyRoutableEventHandler,
  type Module,
  type ModuleContext,
} from '@cookiebot/shared';
import { antiraidCommand } from './commands/antiraid.js';
import { antiraidConfigSchema, antiraidDefaultConfig, type AntiraidConfig } from './config.js';
import { buildAlertButtons, buildAlertEmbed, storeAlert } from './alert.js';
import { evaluate } from './detector.js';
import { handleAntiraidButton } from './handlers.js';
import { recordJoin, tryAcquireAlertCooldown } from './window.js';

const onGuildMemberAdd: AnyRoutableEventHandler<AntiraidConfig> = {
  event: 'guildMemberAdd',
  async execute(ctx: ModuleContext<AntiraidConfig>, member: GuildMember): Promise<void> {
    // Les bots n'entrent jamais dans la fenêtre.
    if (member.user.bot) return;

    const guildId = member.guild.id;
    const config = await ctx.config.get(guildId);
    if (config.alertChannelId === null) return; // Module inerte sans salon.

    let userIds: string[];
    try {
      userIds = await recordJoin(ctx.redis, guildId, member.id, Date.now(), config.joinWindowSeconds);
    } catch (error) {
      // Un anti-raid muet vaut mieux qu'un bot qui crashe sur guildMemberAdd.
      ctx.logger.warn({ error, guildId }, 'antiraid: fenêtre Redis indisponible');
      return;
    }

    const verdict = evaluate(userIds, config, Date.now());
    if (verdict === null) return;

    if (!(await tryAcquireAlertCooldown(ctx.redis, guildId, config.alertCooldownSeconds))) return;

    const alertId = randomUUID().slice(0, 8);
    await storeAlert(ctx.redis, alertId, {
      guildId,
      userIds: verdict.userIds,
      youngUserIds: verdict.youngUserIds,
      detectedAt: verdict.detectedAt,
    });

    const channel = await ctx.client.channels.fetch(config.alertChannelId).catch(() => null);
    if (channel === null || !channel.isTextBased() || typeof (channel as { send?: unknown }).send !== 'function') {
      ctx.logger.warn({ channelId: config.alertChannelId }, "antiraid: salon d'alerte inutilisable");
      return;
    }

    await (channel as { send: (o: unknown) => Promise<unknown> }).send({
      embeds: [buildAlertEmbed({ guildId, userIds: verdict.userIds, youngUserIds: verdict.youngUserIds, detectedAt: verdict.detectedAt }, config.joinWindowSeconds)],
      components: [buildAlertButtons(alertId)],
    });

    const shardCount = parseInt(process.env.GUILD_SHARD_COUNT ?? '1', 10);
    void ctx.redis
      .publish(
        ANTIRAID_DETECTED_CHANNEL,
        serializeAntiraidDetected({
          shardIndex: shardIndexForGuild(guildId, shardCount),
          guildId,
          alertId,
          joinCount: verdict.userIds.length,
          youngCount: verdict.youngUserIds.length,
          windowSeconds: config.joinWindowSeconds,
          detectedAt: verdict.detectedAt,
        }),
      )
      .catch((error: unknown) => {
        ctx.logger.warn({ error, alertId }, 'antiraid: publication de la détection ratée');
      });
  },
};

const onInteraction: AnyRoutableEventHandler<AntiraidConfig> = {
  event: 'interactionCreate',
  async execute(ctx: ModuleContext<AntiraidConfig>, interaction: Interaction): Promise<void> {
    if (!interaction.isButton()) return;
    await handleAntiraidButton(ctx, interaction);
  },
};

const antiraid: Module<AntiraidConfig> = {
  name: 'antiraid',
  description: 'Détection de raids : pic de joins corrélé à l\'âge des comptes. Alerte seule.',
  configSchema: antiraidConfigSchema as unknown as Module<AntiraidConfig>['configSchema'],
  defaultConfig: antiraidDefaultConfig,
  commands: [antiraidCommand],
  events: [onGuildMemberAdd, onInteraction],
};

export default antiraid;
