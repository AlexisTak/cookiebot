export { parseEnv, type Env } from './env.js';
export * from './db.js';
export * from './types.js';
export * from './sanction.js';
export * from './sanctionEvents.js';
export * from './automodEvents.js';
export * from './antiraidEvents.js';
export * from './modLogs.js';

import { parseEnv } from './env.js';

export const env = parseEnv(process.env);
