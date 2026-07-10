import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '@cookiebot/shared';
import { REST, Routes } from 'discord.js';
import { logger } from './core/logger.js';
import { loadModules } from './core/registry.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Script MANUEL. Jamais appelé au boot.
 *
 * Discord rate-limite lourdement le déploiement global des commandes, et sa
 * propagation prend jusqu'à une heure. Le redéployer à chaque redémarrage en
 * watch mode fait taper la limite en quelques minutes.
 *
 * Dev  → déploiement sur DISCORD_DEV_GUILD_ID, propagation instantanée.
 * Prod → déploiement global.
 */
async function main(): Promise<void> {
  const modules = await loadModules(path.join(here, 'modules'));
  const commands = modules.flatMap((module) => (module.commands ?? []).map((c) => c.data));

  if (commands.length === 0) {
    logger.warn('Aucune commande à déployer');
    return;
  }

  const rest = new REST({ version: '10' }).setToken(env.DISCORD_TOKEN);
  const isProd = env.NODE_ENV === 'production';

  if (!isProd && env.DISCORD_DEV_GUILD_ID === undefined) {
    throw new Error('DISCORD_DEV_GUILD_ID est requis hors production. Voir .env.example.');
  }

  const route = isProd
    ? Routes.applicationCommands(env.DISCORD_CLIENT_ID)
    : Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DISCORD_DEV_GUILD_ID!);

  await rest.put(route, { body: commands });

  logger.info(
    {
      scope: isProd ? 'global' : 'guild',
      count: commands.length,
      commands: commands.map((c) => c.name),
    },
    'Commandes déployées',
  );
}

main().catch((error: unknown) => {
  logger.error({ error }, 'Échec du déploiement des commandes');
  process.exit(1);
});
