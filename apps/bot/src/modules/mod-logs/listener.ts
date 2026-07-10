import {
  ANTIRAID_DETECTED_CHANNEL,
  ANTIRAID_RESOLVED_CHANNEL,
  AUTOMOD_FIRED_CHANNEL,
  SANCTIONS_CHANNEL,
  parseAntiraidDetected,
  parseAntiraidResolved,
  parseAutomodFired,
  parseSanctionCreated,
  type AntiraidDetectedPayload,
  type AntiraidResolvedPayload,
  type AutomodFiredPayload,
  type ModLogsConfig,
  type ModuleContext,
  type SanctionCreatedPayload,
} from '@cookiebot/shared';
import { EmbedBuilder } from 'discord.js';
import type { Redis } from 'ioredis';
import { buildAntiraidDetectedEmbed, buildAntiraidResolvedEmbed } from './antiraidEmbeds.js';
import { buildAutomodFiredEmbed } from './automodEmbeds.js';
import { buildSanctionEmbed } from './embeds.js';

// Le contrat du fil vit dans `shared` : ni sanctions ni mod-logs ne s'importent.
export { SANCTIONS_CHANNEL };
export type { SanctionCreatedPayload };

export interface HandleSanctionArgs {
  ctx: ModuleContext<ModLogsConfig>;
  payload: SanctionCreatedPayload;
  myShardIndex: number;
}

export async function handleSanctionCreated(args: HandleSanctionArgs): Promise<void> {
  const { ctx, payload, myShardIndex } = args;

  if (payload.shardIndex !== myShardIndex) return;

  // Une seule lecture de config : « mod-logs actif sur cette guild » ⇔
  // `logChannelId !== null`. Un second `isEnabled()` qui relisait la même clé
  // coûtait un GET Redis de plus et ouvrait une fenêtre de course entre les deux.
  const config = await ctx.config.get(payload.sanction.guildId);
  if (config.logChannelId === null) return;

  await postEmbed(ctx, config.logChannelId, buildSanctionEmbed({ sanction: payload.sanction }));
}

async function postEmbed(
  ctx: ModuleContext<ModLogsConfig>,
  channelId: string,
  embed: EmbedBuilder,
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
    await (channel as { send: (options: { embeds: EmbedBuilder[] }) => Promise<unknown> }).send({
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
        await handleSanctionCreated({ ctx, payload, myShardIndex });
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

export { AUTOMOD_FIRED_CHANNEL };
export type { AutomodFiredPayload };

export async function handleAutomodFired(args: {
  ctx: ModuleContext<ModLogsConfig>;
  payload: AutomodFiredPayload;
  myShardIndex: number;
}): Promise<void> {
  const { ctx, payload, myShardIndex } = args;
  if (payload.shardIndex !== myShardIndex) return;

  const config = await ctx.config.get(payload.guildId);
  if (config.logChannelId === null) return;

  await postEmbed(ctx, config.logChannelId, buildAutomodFiredEmbed(payload));
}

/** S'abonne au canal automod et retourne une fonction de cleanup. */
export async function subscribeAutomodFired(
  ctx: ModuleContext<ModLogsConfig>,
  subscriber: Redis,
  myShardIndex: number,
): Promise<() => Promise<void>> {
  await subscriber.subscribe(AUTOMOD_FIRED_CHANNEL);
  subscriber.on('message', (channel, raw) => {
    if (channel !== AUTOMOD_FIRED_CHANNEL) return;
    void (async () => {
      try {
        await handleAutomodFired({ ctx, payload: parseAutomodFired(raw), myShardIndex });
      } catch (error) {
        ctx.logger.error({ error, channel }, 'Payload automod illisible');
      }
    })();
  });
  return async () => {
    await subscriber.unsubscribe(AUTOMOD_FIRED_CHANNEL);
  };
}

export { ANTIRAID_DETECTED_CHANNEL, ANTIRAID_RESOLVED_CHANNEL };
export type { AntiraidDetectedPayload, AntiraidResolvedPayload };

/**
 * S'abonne aux canaux antiraid (détection + résolution) et retourne
 * une fonction de cleanup.
 *
 * Le cleanup NE ferme PAS la connexion : le canal `sanctions` la partage,
 * et c'est `subscribeSanctions` qui la ferme en dernier.
 */
export async function subscribeAntiraid(
  ctx: ModuleContext<ModLogsConfig>,
  subscriber: Redis,
  myShardIndex: number,
): Promise<() => Promise<void>> {
  await subscriber.subscribe(ANTIRAID_DETECTED_CHANNEL, ANTIRAID_RESOLVED_CHANNEL);
  subscriber.on('message', (channel, raw) => {
    if (channel !== ANTIRAID_DETECTED_CHANNEL && channel !== ANTIRAID_RESOLVED_CHANNEL) return;
    void (async () => {
      try {
        const isDetected = channel === ANTIRAID_DETECTED_CHANNEL;
        const payload = isDetected ? parseAntiraidDetected(raw) : parseAntiraidResolved(raw);
        if (payload.shardIndex !== myShardIndex) return;

        const config = await ctx.config.get(payload.guildId);
        if (config.logChannelId === null) return;

        const embed = isDetected
          ? buildAntiraidDetectedEmbed(payload as AntiraidDetectedPayload)
          : buildAntiraidResolvedEmbed(payload as AntiraidResolvedPayload);
        await postEmbed(ctx, config.logChannelId, embed);
      } catch (error) {
        ctx.logger.error({ error, channel }, 'Payload antiraid illisible');
      }
    })();
  });
  return async () => {
    await subscriber.unsubscribe(ANTIRAID_DETECTED_CHANNEL, ANTIRAID_RESOLVED_CHANNEL);
  };
}
