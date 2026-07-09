import { env } from '@cookiebot/shared';
import { createDb } from './client.js';

/**
 * Singleton `Db`. Une seule instance par process : chaque appel à
 * `postgres()` ouvre son propre pool de connexions.
 */
export const db = createDb(env.DATABASE_URL);
export { createDb } from './client.js';
