import {
  SANCTIONS_CHANNEL,
  parseSanctionCreated,
  type ModLogsConfig,
  type ModuleContext,
  type SanctionCreatedPayload,
} from '@cookiebot/shared';
import type { Redis } from 'ioredis';
import { buildSanctionEmbed } from './embeds.js';

// Le contrat du fil vit dans `shared` : ni sanctions ni mod-logs ne s'importent.
export { SANCTIONS_CHANNEL };
export type { SanctionCreatedPayload };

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
    // `channel.isTextBased()` est vrai pour des unions qui incluent
    // `PartialGroupDMChannel` (sans `.send`). On filtre à l'exécution.
    if (typeof (channel as { send?: unknown }).send !== 'function') {
      ctx.logger.warn({ channelId }, 'Salon de logs non envoyable');
      return;
    }
    await (channel as { send: (options: { embeds: typeof embed[] }) => Promise<unknown> }).send({
      embeds: [embed],
    });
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
        // Revivifie les Date : `JSON.parse` seul rendrait `createdAt` en string,
        // et `buildSanctionEmbed` appelle `.getTime()` dessus.
        const payload = parseSanctionCreated(raw);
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
