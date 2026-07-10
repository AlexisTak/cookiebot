import {
  modLogsConfigSchema,
  modLogsDefaultConfig,
  type ModLogsConfig,
  type Module,
} from '@cookiebot/shared';
import { createRedis } from '../../lib/redis.js';
import { subscribeAntiraid, subscribeAutomodFired, subscribeSanctions } from './listener.js';
import { events } from './events.js';

const modLogs: Module<ModLogsConfig> = {
  name: 'mod-logs',
  description: 'Poste des embeds dans un salon configuré pour 5 events Discord et les sanctions.',
  configSchema: modLogsConfigSchema,
  defaultConfig: modLogsDefaultConfig,
  events,

  async init(ctx) {
    // Multi-instance : on ne poste que si notre shardIndex correspond.
    // Défaut 0/1 → single instance, on poste tout.
    // Un index NaN n'égalerait jamais celui d'un payload : le salon de logs
    // resterait vide sans le moindre message d'erreur. On refuse de démarrer.
    const myShardIndex = parseInt(process.env.GUILD_SHARD_INDEX ?? '0', 10);
    if (!Number.isInteger(myShardIndex) || myShardIndex < 0) {
      throw new Error(
        `GUILD_SHARD_INDEX invalide : ${process.env.GUILD_SHARD_INDEX ?? '(absent)'} (attendu : entier >= 0)`,
      );
    }

    // Une connexion dédiée au mode subscribe (cf. lib/redis.ts).
    const subscriber = createRedis('subscriber');
    await subscriber.connect();

    // Une seule connexion subscriber pour les trois canaux : ioredis multiplexe.
    const cleanupSanctions = await subscribeSanctions(ctx, subscriber, myShardIndex);
    const cleanupAutomod = await subscribeAutomodFired(ctx, subscriber, myShardIndex);
    const cleanupAntiraid = await subscribeAntiraid(ctx, subscriber, myShardIndex);
    const cleanup = async (): Promise<void> => {
      await cleanupAntiraid();
      await cleanupAutomod();
      await cleanupSanctions(); // dernier : il ferme la connexion
    };

    // Cleanup best-effort sur arrêt du process.
    const onExit = (): void => {
      void cleanup().catch((error: unknown) => {
        ctx.logger.error({ error }, 'Échec du cleanup du subscriber mod-logs');
      });
    };
    process.once('SIGINT', onExit);
    process.once('SIGTERM', onExit);
    process.once('beforeExit', onExit);
  },
};

export default modLogs;
