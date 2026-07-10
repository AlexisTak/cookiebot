import {
  SANCTIONS_CHANNEL,
  createSanctionSchema,
  serializeSanctionCreated,
  shardIndexForGuild,
  type CreateSanction,
  type ModuleContext,
  type Sanction,
} from '@cookiebot/shared';

/**
 * Crée une sanction et notifie les modules intéressés (mod-logs).
 *
 * Point d'entrée unique : toute commande de modération à venir (`/warn`,
 * `/mute`, `/kick`, `/ban`) passe par ici plutôt que d'appeler
 * `db.sanction.create` en direct, sans quoi la sanction n'apparaîtrait
 * jamais dans le salon de logs.
 *
 * La publication Redis est best-effort : une sanction persistée en base
 * mais non loggée reste une sanction valide. L'inverse — échouer la
 * sanction parce que Redis est tombé — serait un mauvais compromis pour
 * un modérateur en train de bannir un raid.
 */
export async function createSanction(ctx: ModuleContext, input: CreateSanction): Promise<Sanction> {
  // Le dépôt ne valide pas (couche fine sur SQL) : la validation vit ici.
  const validated = createSanctionSchema.parse(input);

  const sanction = await ctx.db.sanction.create({
    ...validated,
    durationSeconds: 'durationSeconds' in validated ? validated.durationSeconds : null,
    deleteMessageDays:
      'deleteMessageDays' in validated ? (validated.deleteMessageDays ?? null) : null,
    expiresAt: 'expiresAt' in validated ? validated.expiresAt : null,
  });

  const shardCount = parseInt(process.env.GUILD_SHARD_COUNT ?? '1', 10);
  try {
    await ctx.redis.publish(
      SANCTIONS_CHANNEL,
      serializeSanctionCreated({
        shardIndex: shardIndexForGuild(sanction.guildId, shardCount),
        sanction,
      }),
    );
  } catch (error) {
    ctx.logger.error(
      { error, sanctionId: sanction.id },
      'Sanction persistée mais publication Redis échouée : elle ne sera pas loggée',
    );
  }

  return sanction;
}
