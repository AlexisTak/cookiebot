// apps/bot/src/modules/antiraid/handlers.ts
import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import type { ButtonInteraction, GuildMember } from 'discord.js';
import {
  ANTIRAID_RESOLVED_CHANNEL,
  serializeAntiraidResolved,
  shardIndexForGuild,
  type AntiraidAction,
  type ModuleContext,
} from '@cookiebot/shared';
import { buildConfirmButtons, loadAlert, parseCustomId, type AlertRecord } from './alert.js';
import { banBatch, kickBatch, lockdownGuild, unlockGuild, type BatchOutcome } from './actions.js';
import type { AntiraidConfig } from './config.js';

/**
 * `setDefaultMemberPermissions` ne protège QUE les slash commands. Elle ne
 * s'applique pas aux boutons : n'importe quel membre voyant le message d'alerte
 * peut cliquer. Chaque action déclare donc la permission exigée du cliqueur, et
 * le handler la vérifie lui-même. Sans ce garde, on livre un bouton de
 * bannissement de masse à tout le serveur.
 */
export const REQUIRED_PERMISSION: Record<AntiraidAction, bigint> = {
  lockdown: PermissionFlagsBits.ManageGuild,
  unlock: PermissionFlagsBits.ManageGuild,
  kick: PermissionFlagsBits.KickMembers,
  ban: PermissionFlagsBits.BanMembers,
  ignored: PermissionFlagsBits.ManageMessages,
};

const NEEDS_CONFIRMATION = new Set<AntiraidAction>(['kick', 'ban']);

export async function handleAntiraidButton(
  ctx: ModuleContext<AntiraidConfig>,
  interaction: ButtonInteraction,
): Promise<void> {
  const parsed = parseCustomId(interaction.customId);
  if (parsed === null) return; // Bouton d'un autre module.

  const guild = interaction.guild;
  if (guild === null || interaction.guildId === null) return;

  if (interaction.memberPermissions === null || !interaction.memberPermissions.has(REQUIRED_PERMISSION[parsed.action])) {
    await interaction.reply({
      content: "Tu n'as pas la permission requise pour cette action.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const alert = await loadAlert(ctx.redis, parsed.alertId);
  if (alert === null) {
    await interaction.reply({
      content: "Cette alerte n'est plus actionnable (elle a expiré).",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Kick et ban demandent un second clic.
  if (NEEDS_CONFIRMATION.has(parsed.action) && !parsed.confirmed) {
    const action = parsed.action as 'kick' | 'ban';
    await interaction.update({
      components: [buildConfirmButtons(action, parsed.alertId)],
    });
    return;
  }

  const config = await ctx.config.get(interaction.guildId);
  const reason = `[antiraid] alerte ${parsed.alertId}`;
  let outcome: BatchOutcome = { succeeded: [], skipped: [] };

  switch (parsed.action) {
    case 'lockdown':
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await lockdownGuild(guild, reason);
      await interaction.editReply({ content: 'Serveur verrouillé. Utilise `/antiraid unlock` pour lever.' });
      break;

    case 'unlock':
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await unlockGuild(guild, config.normalVerificationLevel, reason);
      await interaction.editReply({ content: 'Lockdown levé.' });
      break;

    case 'kick':
    case 'ban': {
      // Le lot dépasse les 3 secondes de Discord : on défère avant d'agir.
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const args = {
        ctx,
        guild,
        moderator: interaction.member as GuildMember,
        // TOUJOURS youngUserIds : bannir un membre légitime arrivé pendant le
        // raid est précisément le dégât que ce module doit éviter.
        userIds: alert.youngUserIds,
        reason,
        maxBatchSize: config.maxBatchSize,
      };
      outcome = parsed.action === 'kick' ? await kickBatch(args) : await banBatch(args);
      await interaction.editReply({ content: formatOutcome(parsed.action, outcome) });
      break;
    }

    case 'ignored':
      await interaction.update({ components: [] });
      break;
  }

  await publishResolved(ctx, {
    guildId: interaction.guildId,
    alertId: parsed.alertId,
    action: parsed.action,
    moderatorId: interaction.user.id,
    outcome,
  });
}

function formatOutcome(action: 'kick' | 'ban', outcome: BatchOutcome): string {
  const verb = action === 'kick' ? 'expulsé(s)' : 'banni(s)';
  const skipped = outcome.skipped.length;
  const suffix = skipped === 0 ? '' : `, ${skipped} ignorée(s) (permissions ou hiérarchie)`;
  return `${outcome.succeeded.length} ${verb}${suffix}.`;
}

async function publishResolved(
  ctx: ModuleContext<AntiraidConfig>,
  args: {
    guildId: string;
    alertId: string;
    action: AntiraidAction;
    moderatorId: string;
    outcome: BatchOutcome;
  },
): Promise<void> {
  const shardCount = parseInt(process.env.GUILD_SHARD_COUNT ?? '1', 10);
  try {
    await ctx.redis.publish(
      ANTIRAID_RESOLVED_CHANNEL,
      serializeAntiraidResolved({
        shardIndex: shardIndexForGuild(args.guildId, shardCount),
        guildId: args.guildId,
        alertId: args.alertId,
        action: args.action,
        moderatorId: args.moderatorId,
        affected: args.outcome.succeeded.length,
        skipped: args.outcome.skipped.length,
        resolvedAt: Date.now(),
      }),
    );
  } catch (error) {
    // Best-effort : l'action a eu lieu, seule sa trace manque.
    ctx.logger.warn({ error, alertId: args.alertId }, 'antiraid: publication de la résolution ratée');
  }
}

export type { AlertRecord };
