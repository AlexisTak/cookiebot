// apps/bot/src/modules/antiraid/actions.ts
import { randomUUID } from 'node:crypto';
import { GuildFeature, GuildVerificationLevel, PermissionFlagsBits } from 'discord.js';
import type { Guild, GuildMember } from 'discord.js';
import type { ModuleContext } from '@cookiebot/shared';
import { createSanction } from '../../lib/createSanction.js';
import { ModerationError, assertCanModerate, fetchTarget } from '../../lib/permissions.js';
import type { AntiraidConfig } from './config.js';

export interface BatchOutcome {
  succeeded: string[];
  skipped: { userId: string; refusal: string }[];
}

export interface BatchArgs {
  ctx: ModuleContext<AntiraidConfig>;
  guild: Guild;
  moderator: GuildMember;
  /** TOUJOURS `youngUserIds`, jamais toute la fenêtre. */
  userIds: readonly string[];
  reason: string;
  maxBatchSize: number;
}

/**
 * Verrouille le serveur : deux appels au niveau du serveur, aucun overwrite de
 * salon touché, donc aucune permission custom écrasée.
 *
 * Le niveau ne fait que MONTER. Poser `High` (3) sur un serveur déjà en
 * `VeryHigh` (4) abaisserait sa sécurité.
 */
export async function lockdownGuild(guild: Guild, reason: string): Promise<void> {
  const target: GuildVerificationLevel =
    guild.verificationLevel >= GuildVerificationLevel.VeryHigh
      ? guild.verificationLevel
      : GuildVerificationLevel.High;
  if (guild.verificationLevel < target) {
    await guild.setVerificationLevel(target, reason);
  }
  if (!guild.features.includes(GuildFeature.InvitesDisabled)) {
    await guild.disableInvites(true);
  }
}

/** Restaure le niveau *configuré* : aucun état runtime n'a été capturé. */
export async function unlockGuild(
  guild: Guild,
  normalVerificationLevel: GuildVerificationLevel,
  reason: string,
): Promise<void> {
  await guild.setVerificationLevel(normalVerificationLevel, reason);
  await guild.disableInvites(false);
}

async function runBatch(
  args: BatchArgs,
  permission: bigint,
  sanctionType: 'kick' | 'ban',
  act: (guild: Guild, target: GuildMember, reason: string) => Promise<void>,
): Promise<BatchOutcome> {
  const { ctx, guild, moderator, reason } = args;
  const targets = args.userIds.slice(0, args.maxBatchSize);
  const outcome: BatchOutcome = { succeeded: [], skipped: [] };

  // La sanction porte une clé étrangère vers `guild` : un serveur jamais
  // rencontré ferait échouer l'insertion. Une fois avant la boucle suffit.
  await ctx.db.guild.upsert(guild.id, guild.name);

  for (const userId of targets) {
    try {
      const target = await fetchTarget(guild, userId);
      if (target === null) {
        outcome.skipped.push({ userId, refusal: 'not_member' });
        continue;
      }

      // Hiérarchie de rôles comprise. Une cible refusée est sautée, pas fatale :
      // un raid où le bot ne peut pas toucher un compte ne doit pas laisser les
      // dix autres en place.
      assertCanModerate({ guild, moderator, target, permission });

      await act(guild, target, reason);
      await createSanction(ctx, {
        id: randomUUID(),
        guildId: guild.id,
        userId,
        moderatorId: moderator.id,
        type: sanctionType,
        reason,
      });
      outcome.succeeded.push(userId);
    } catch (error) {
      const refusal = error instanceof ModerationError ? error.refusal : 'unknown';
      if (refusal === 'unknown') {
        ctx.logger.warn({ error, userId, action: sanctionType }, 'antiraid: cible en échec');
      }
      outcome.skipped.push({ userId, refusal });
    }
  }

  return outcome;
}

export function kickBatch(args: BatchArgs): Promise<BatchOutcome> {
  return runBatch(args, PermissionFlagsBits.KickMembers, 'kick', async (_guild, target, reason) => {
    await target.kick(reason);
  });
}

export function banBatch(args: BatchArgs): Promise<BatchOutcome> {
  return runBatch(args, PermissionFlagsBits.BanMembers, 'ban', async (guild, target, reason) => {
    await guild.members.ban(target.id, { reason });
  });
}
