import { env } from '@cookiebot/shared';
import { Redis } from 'ioredis';

/**
 * Crée une connexion Redis.
 *
 * ioredis interdit d'émettre des commandes normales sur une connexion
 * passée en mode subscribe. Le pub/sub d'invalidation de config exige donc
 * DEUX connexions distinctes : une pour lire/écrire, une pour écouter.
 */
export function createRedis(role: 'client' | 'subscriber'): Redis {
  const redis = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: role === 'subscriber' ? null : 3,
    connectionName: `cookiebot-${role}`,
  });
  return redis;
}
