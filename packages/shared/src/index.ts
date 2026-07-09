export { parseEnv, type Env } from './env.js';
export * from './db.js';
export * from './types.js';
export * from './sanction.js';

import { parseEnv } from './env.js';

export const env = parseEnv(process.env);
