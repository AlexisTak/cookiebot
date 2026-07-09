import {
  modLogsConfigSchema,
  modLogsDefaultConfig,
  type ModLogsConfig,
  type Module,
} from '@cookiebot/shared';
import { createRedis } from '../../lib/redis.js';
import { subscribeSanctions } from './listener.js';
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
    const myShardIndex = parseInt(process.env.GUILD_SHARD_INDEX ?? '0', 10);

    // Une connexion dédiée au mode subscribe (cf. lib/redis.ts).
    const subscriber = createRedis('subscriber');
    await subscriber.connect();

    const cleanup = await subscribeSanctions(ctx, subscriber, myShardIndex);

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
