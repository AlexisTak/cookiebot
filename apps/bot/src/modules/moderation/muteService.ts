import { randomUUID } from 'node:crypto';
import type { CreateSanction, ModuleContext, Sanction } from '@cookiebot/shared';
import type { Guild, GuildMember } from 'discord.js';
import type { Logger } from 'pino';
import { createSanction } from '../../lib/createSanction.js';
import type { ModerationConfig } from './config.js';

const MIN_SECONDS = 1;
const MAX_SECONDS = 31_536_000; // 1 an

export interface MuteDeps {
  ctx: ModuleContext;
  getConfig(guildId: string): Promise<ModerationConfig>;
  now(): Date;
  fetchGuild(guildId: string): Promise<Guild | null>;
}

export interface ApplyArgs {
  guildId: string;
  targetUserId: string;
  moderatorId: string;
  durationSeconds: number;
  reason: string;
}

export type ApplyOutcome =
  | { outcome: 'created'; sanction: Sanction }
  | { outcome: 'persistence_failed' }
  | { outcome: 'config_missing' }
  | { outcome: 'not_member' };

/**
 * Applique un mute. Action Discord AVANT persistance (comme C1) :
 * un échec d'enregistrement ne doit pas invalider une action qui a eu lieu.
 *
 * Re-mute : si un mute actif existe, on insère une ligne de clôture
 * (expires_at = now() - 1ms, durée 1) puis le nouveau mute. La trace reste
 * dans /history ; findActiveMute ne considère que les expires_at > now().
 *
 * DM : aucun. Le membre voit son rôle, comprend.
 *
 * Note : `assertCanModerate` n'est PAS appelé ici — le service n'a ni le
 * `Guild` complet ni le modérateur fetché. Cette vérification vit dans le
 * handler (Task 5), qui passe ces deux objets et bloque avant d'appeler
 * `muteMember`. Le service se concentre sur : bornes de durée, config, exécution
 * de l'action Discord, persistance.
 */
export async function muteMember(
  deps: MuteDeps,
  args: ApplyArgs,
  guildName: string,
  target: GuildMember | null,
  existingMute?: Sanction | null,
): Promise<ApplyOutcome> {
  if (args.durationSeconds < MIN_SECONDS || args.durationSeconds > MAX_SECONDS) {
    throw new RangeError(
      `durationSeconds hors bornes : ${args.durationSeconds} (attendu 1..${MAX_SECONDS})`,
    );
  }

  const config = await deps.getConfig(args.guildId);
  if (config.mutedRoleId === null) {
    return { outcome: 'config_missing' };
  }
  if (target === null) {
    return { outcome: 'not_member' };
  }

  // Re-mute : on clôture l'ancien si présent.
  if (existingMute) {
    const closureExpiresAt = new Date(deps.now().getTime() - 1);
    await createSanction(deps.ctx, {
      id: randomUUID(),
      guildId: args.guildId,
      userId: args.targetUserId,
      moderatorId: args.moderatorId,
      type: 'mute',
      reason: 'expiration (re-mute)',
      durationSeconds: 1,
      expiresAt: closureExpiresAt,
    });
  }

  // Action Discord (idempotent si le rôle est déjà là).
  if (!target.roles.cache.has(config.mutedRoleId)) {
    try {
      await target.roles.add(config.mutedRoleId, args.reason);
    } catch (error) {
      deps.ctx.logger.error(
        { error, type: 'mute', userId: args.targetUserId },
        "Action Discord en échec pour le mute : rien n'a été enregistré",
      );
      throw error;
    }
  }

  // Persistance.
  const expiresAt = new Date(deps.now().getTime() + args.durationSeconds * 1000);
  const input: CreateSanction = {
    id: randomUUID(),
    guildId: args.guildId,
    userId: args.targetUserId,
    moderatorId: args.moderatorId,
    type: 'mute',
    reason: args.reason,
    durationSeconds: args.durationSeconds,
    expiresAt,
  };

  try {
    await deps.ctx.db.guild.upsert(args.guildId, guildName);
    const sanction = await createSanction(deps.ctx, input);
    deps.ctx.logger.info(
      {
        guildId: args.guildId,
        userId: args.targetUserId,
        moderatorId: args.moderatorId,
        durationSeconds: args.durationSeconds,
        expiresAt,
      },
      'Mute appliqué',
    );
    return { outcome: 'created', sanction };
  } catch (error) {
    deps.ctx.logger.error(
      { error, type: 'mute', userId: args.targetUserId },
      'Sanction appliquée mais non enregistrée',
    );
    return { outcome: 'persistence_failed' };
  }
}

export type RemoveOutcome = 'no_active_mute' | 'role_removed' | 'member_left';

export interface RemoveArgs {
  guildId: string;
  targetUserId: string;
  moderatorId: string;
  reason?: string;
}

/**
 * Lève un mute actif. Retire le rôle Discord si le membre est encore là.
 * N'inscrit RIEN en base : la trace historique reste la ligne d'origine
 * (findActiveMute ne la trouve plus après expires_at < now, et le sweep
 * rattrapera si on a manqué l'expiration).
 *
 * Le retrait du rôle est observable par mod-logs via guildMemberUpdate.
 */
export async function remove(
  deps: MuteDeps,
  args: RemoveArgs,
  guildName: string,
  target: GuildMember | null,
  activeMute: Sanction | null,
): Promise<RemoveOutcome> {
  if (activeMute === null) {
    return 'no_active_mute';
  }

  if (target === null) {
    deps.ctx.logger.info(
      { muteId: activeMute.id, userId: args.targetUserId },
      'Mute levé (membre parti)',
    );
    return 'member_left';
  }

  const config = await deps.getConfig(args.guildId);
  if (config.mutedRoleId === null) {
    // Pas de config pour lever : on log et on retourne comme si levé.
    deps.ctx.logger.warn(
      { guildId: args.guildId, userId: args.targetUserId, muteId: activeMute.id },
      'Mute actif mais pas de rôle muet configuré',
    );
    return 'role_removed';
  }

  if (!target.roles.cache.has(config.mutedRoleId)) {
    deps.ctx.logger.info(
      { muteId: activeMute.id, userId: args.targetUserId },
      'Mute levé (rôle déjà absent)',
    );
    return 'role_removed';
  }

  await target.roles.remove(config.mutedRoleId, args.reason ?? 'unmute');
  deps.ctx.logger.info(
    {
      muteId: activeMute.id,
      userId: args.targetUserId,
      moderatorId: args.moderatorId,
    },
    'Mute levé',
  );
  return 'role_removed';
}

const UNKNOWN_MEMBER = 10_007;

/**
 * Retire le rôle muet d'un membre. Helper privé partagé entre `remove`
 * (handler /unmute) et `sweepExpired` (sweeper).
 *
 * @returns `true` si le rôle a été retiré ; `false` si déjà absent, si
 *          le membre a quitté, ou si une autre erreur Discord a été
 *          rencontrée.
 */
async function removeMuteRole(
  guild: Guild,
  roleId: string,
  userId: string,
  logger: Logger,
  muteId: string,
  reason?: string,
): Promise<boolean> {
  let member: GuildMember;
  try {
    member = await guild.members.fetch(userId);
  } catch (error) {
    if ((error as { code?: unknown }).code === UNKNOWN_MEMBER) {
      logger.info({ muteId, userId }, 'Mute expiré, membre parti');
      return false;
    }
    logger.error({ error, userId, guildId: guild.id, muteId }, 'Fetch membre impossible');
    return false;
  }

  if (!member.roles.cache.has(roleId)) {
    return false;
  }

  try {
    await member.roles.remove(roleId, reason ?? 'mute expiré');
    return true;
  } catch (error) {
    logger.error(
      { error, op: 'remove', guildId: guild.id, userId, roleId, muteId },
      'Échec Discord roles.remove',
    );
    return false;
  }
}

/**
 * Sweep : lève les mutes dont `expires_at <= now()`.
 *
 * `LIMIT 100` par tick (anti-blocage). Retourne le nombre de mutes
 * effectivement levés.
 */
export async function sweepExpired(deps: MuteDeps): Promise<number> {
  const rows = await deps.ctx.db.sanction.listExpiredMutes(100);
  let count = 0;

  for (const row of rows) {
    const guild = await deps.fetchGuild(row.guildId);
    if (guild === null) {
      deps.ctx.logger.warn(
        { guildId: row.guildId, userId: row.userId },
        'Mute expiré, bot pas dans la guild',
      );
      continue;
    }

    const config = await deps.getConfig(row.guildId);
    if (config.mutedRoleId === null) {
      deps.ctx.logger.warn(
        { guildId: row.guildId, userId: row.userId, sanctionId: row.id },
        'Mute expiré mais config absente',
      );
      continue;
    }

    const removed = await removeMuteRole(
      guild,
      config.mutedRoleId,
      row.userId,
      deps.ctx.logger,
      row.id,
      'mute expiré',
    );
    if (removed) {
      count += 1;
      deps.ctx.logger.debug(
        { muteId: row.id, guildId: row.guildId, userId: row.userId },
        'Mute expiré levé',
      );
    }
  }

  if (count > 0) {
    deps.ctx.logger.info({ count }, 'Sweep mutes');
  }
  return count;
}
