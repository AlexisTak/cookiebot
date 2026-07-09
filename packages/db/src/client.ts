import postgres from 'postgres';
import type { Db } from '@cookiebot/shared';
import { createGuildRepo } from './repositories/guild.js';
import { createGuildConfigRepo } from './repositories/guildConfig.js';
import { createModuleStateRepo } from './repositories/moduleState.js';
import { createSanctionRepo } from './repositories/sanction.js';

/**
 * Construit un `Db` complet à partir d'une URL Postgres.
 *
 * ⚠ `prepare: false` est NON NÉGOCIABLE. Le pooler Supabase (port 6543,
 * mode transaction) multiplexe plusieurs clients sur une même connexion
 * physique : un prepared statement préparé sur l'un n'est pas visible
 * de l'autre. Sans ce réglage, les erreurs sont intermittentes et
 * leur message ne désigne pas la cause.
 *
 * Aucun appel réseau n'est fait ici : `postgres.js` est paresseux,
 * la première vraie connexion attend la première requête.
 */
export function createDb(databaseUrl: string): Db & { $close: () => Promise<void> } {
  // postgres.js est paresseux : il ne valide pas l'URL avant la première
  // requête. Comme on veut un échec net dès la construction (et pas un
  // crash à retardement au premier event Discord), on vérifie ici que
  // l'URL ressemble à une URL Postgres.
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL invalide : URL non parsable');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(
      `DATABASE_URL invalide : protocole ${parsed.protocol} (attendu : postgres: ou postgresql:)`,
    );
  }

  const sql = postgres(databaseUrl, {
    prepare: false,
    // Nommage lisible côté Supabase (pg_stat_activity).
    connection: { application_name: 'cookiebot' },
  });

  return {
    ...createGuildRepo(sql),
    ...createGuildConfigRepo(sql),
    ...createModuleStateRepo(sql),
    ...createSanctionRepo(sql),
    $close: () => sql.end({ timeout: 5 }),
  };
}
