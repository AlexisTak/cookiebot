import { randomUUID } from 'node:crypto';
import type { CreateSanction, ModuleContext, Sanction } from '@cookiebot/shared';
import type { Guild, GuildMember } from 'discord.js';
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
 * `apply`. Le service se concentre sur : bornes de durée, config, exécution
 * de l'action Discord, persistance.
 */
export async function apply(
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
