import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '@cookiebot/db';
import { env, type AnyModule, type ModuleContext } from '@cookiebot/shared';
import { Events } from 'discord.js';
import { createClient } from './core/client.js';
import { ConfigService } from './core/config.js';
import { installProcessHandlers } from './core/errors.js';
import { logger, moduleLogger } from './core/logger.js';
import { loadModules } from './core/registry.js';
import { Router } from './core/router.js';
import { ModuleStateService } from './core/state.js';
import { createRedis } from './lib/redis.js';

const here = path.dirname(fileURLToPath(import.meta.url));

async function bootstrap(): Promise<void> {
  // 1. env est déjà validé à l'import de @cookiebot/shared : un .env incomplet
  //    a fait échouer le process avant d'arriver ici.
  logger.info({ env: env.NODE_ENV }, 'Démarrage');

  // 2. Infrastructure d'abord. Un bot en ligne sans base ni cache ne produit
  //    que des erreurs visibles par les membres — et l'anti-raid, privé de son
  //    état Redis partagé, ne tourne pas, silencieusement.
  const redis = createRedis('client');
  const subscriber = createRedis('subscriber');

  await redis.connect();
  await subscriber.connect();
  logger.info('Redis connecté');

  // 3. Découverte des modules.
  const modules: AnyModule[] = await loadModules(path.join(here, 'modules'));
  logger.info({ modules: modules.map((m) => m.name) }, 'Modules chargés');

  const client = createClient();
  const config = new ConfigService({ db, redis, subscriber, logger });
  await config.listen();
  const state = new ModuleStateService({ db, redis, logger });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- registre hétérogène : voir AnyModule dans shared/types.ts
  const contexts = new Map<string, ModuleContext<any>>(
    modules.map((module) => [
      module.name,
      {
        client,
        logger: moduleLogger(module.name),
        db,
        redis,
        config: config.forModule(module),
      },
    ]),
  );

  // 4. Un listener par event, avant login pour ne rien manquer.
  new Router({ client, modules, state, contexts, logger }).register();

  const shutdown = async (): Promise<void> => {
    // `client.destroy()` rend une Promise : sans `await`, le process peut
    // sortir avant que la connexion Discord soit réellement fermée.
    await client.destroy();
    await db.$close();
    redis.disconnect();
    subscriber.disconnect();
  };
  installProcessHandlers(shutdown, logger);

  // 6. init() après ready : un module peut vouloir toucher au client connecté.
  client.once(Events.ClientReady, (ready) => {
    logger.info({ tag: ready.user.tag }, 'Connecté à Discord');

    for (const module of modules) {
      if (module.init === undefined) continue;
      const ctx = contexts.get(module.name);
      if (ctx === undefined) continue;

      // Un init() en échec désactive CE module, pas le bot.
      void module.init(ctx).catch((error: unknown) => {
        logger.error({ error, module: module.name }, 'init() en échec, module ignoré');
      });
    }
  });

  // 5. Login en dernier.
  await client.login(env.DISCORD_TOKEN);
}

// Un échec de bootstrap est fatal : mieux vaut ne pas démarrer qu'à moitié.
bootstrap().catch((error: unknown) => {
  logger.error({ error }, 'Échec du démarrage');
  process.exit(1);
});
