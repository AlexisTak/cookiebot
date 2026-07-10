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
  muteMember,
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
 * Délègue l'action et la persistance à `MuteService.muteMember`.
 */
export async function handleMute(
  ctx: ModuleContext,
  interaction: ChatInputCommandInteraction,
  deps: MuteDeps,
  _getConfig: (guildId: string) => Promise<ModerationConfig>,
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

  const result = await muteMember(deps, applyArgs, guild.name, target, existingMute);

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
  _getConfig: (guildId: string) => Promise<ModerationConfig>,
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
