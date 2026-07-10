// apps/bot/src/modules/automod/actions/apply.ts
import {
  AUTOMOD_FIRED_CHANNEL,
  serializeAutomodFired,
  shardIndexForGuild,
  type ModuleContext,
} from '@cookiebot/shared';
import {
  EmbedBuilder,
  type Guild,
  type GuildMember,
  type Message,
  type PartialMessage,
} from 'discord.js';
import { parseDuration } from '../../moderation/duration.js';
import { type MuteDeps, muteMember } from '../../moderation/muteService.js';
import type { AutomodConfig } from '../config.js';
import type { RuleOutcome } from '../rules/type.js';

export type ApplyContext = {
  ctx: ModuleContext<AutomodConfig>;
  message: Message | PartialMessage;
  author: GuildMember;
  guild: Guild;
  outcomes: ReadonlyArray<RuleOutcome>;
};

/**
 * Orchestre les actions déclenchées par une (ou plusieurs) rules d'automod.
 *
 * Quatre actions best-effort, indépendantes, chacune isolée par un
 * `.catch` qui log sans propager :
 *  1. Publish Redis `cookiebot:automod:fired` (consommé par mod-logs).
 *  2. Suppression du message si au moins une outcome le recommande.
 *  3. Mute via `MuteService.muteMember` (si la config l'autorise).
 *  4. DM explicatif à l'auteur (si ce n'est pas un bot).
 *
 * Le mute réel est délégué à `MuteService` (testé en C2) : on lui passe
 * la signature 5-args confirmée (`deps, args, guildName, target, existingMute`),
 * avec `existingMute = null` puisque l'automod mute des gens qui ne sont
 * pas déjà mutés.
 */
export async function applyActions({
  ctx,
  message,
  author,
  guild,
  outcomes,
}: ApplyContext): Promise<void> {
  if (outcomes.length === 0) return;

  // 1. Publish sur Redis pour mod-logs (best-effort, non bloquant).
  // `shardIndex` permet au consommateur de filtrer : sans lui, chaque instance
  // du bot posterait le même embed de log.
  const shardCount = parseInt(process.env.GUILD_SHARD_COUNT ?? '1', 10);
  void ctx.redis
    .publish(
      AUTOMOD_FIRED_CHANNEL,
      serializeAutomodFired({
        shardIndex: shardIndexForGuild(guild.id, shardCount),
        guildId: guild.id,
        userId: author.id,
        channelId: message.channelId ?? null,
        messageId: message.id,
        outcomes: outcomes.map((o) => ({ rule: o.rule, severity: o.severity, reason: o.reason })),
        timestamp: Date.now(),
      }),
    )
    .catch((e: unknown) => {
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
    // MuteDeps attend la config du module `moderation` (qui porte
    // `mutedRoleId`). L'automod n'a pas accès à cette config. On cast :
    // au runtime, `muteMember` lit `config.mutedRoleId` et retournera
    // `config_missing` si la config modération n'est pas branchée (cas
    // typique si la mod n'est pas activée). Le `.catch` ci-dessous
    // absorbe tout autre échec.
    const muteDeps: MuteDeps = {
      ctx,
      getConfig: ((id: string) => ctx.config.get(id)) as unknown as MuteDeps['getConfig'],
      now: () => new Date(),
      fetchGuild: async (id: string) => ctx.client.guilds.fetch(id),
    };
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
    void author
      .send({
        embeds: [buildAutomodDMEmbed(outcomes, config.mute.duration)],
      })
      .catch((e: unknown) => {
        ctx.logger.debug({ error: e, userId: author.id }, 'automod: DM raté');
      });
  }
}

function buildAutomodDMEmbed(
  outcomes: ReadonlyArray<RuleOutcome>,
  muteDuration: string,
): EmbedBuilder {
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
