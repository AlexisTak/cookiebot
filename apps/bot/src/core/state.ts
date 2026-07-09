import type { Db } from '@cookiebot/shared';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

const CACHE_TTL_SECONDS = 60;

export interface ModuleStateServiceDeps {
  db: Db;
  redis: Redis;
  logger: Logger;
}

/**
 * Répond à « le module X est-il activé sur le serveur Y ».
 *
 * On cache la LISTE des modules actifs d'une guild sous une seule clé, pas un
 * booléen par module : le routeur interroge plusieurs modules pour un même
 * event, et une clé par module multiplierait les aller-retours Redis.
 * TTL court (60s) car l'activation est une action rare mais qu'on veut voir
 * prendre effet vite, y compris sans invalidation explicite.
 */
export class ModuleStateService {
  static cacheKey(guildId: string): string {
    return `cookiebot:modules:${guildId}`;
  }

  readonly #db: Db;
  readonly #redis: Redis;
  readonly #logger: Logger;

  constructor(deps: ModuleStateServiceDeps) {
    this.#db = deps.db;
    this.#redis = deps.redis;
    this.#logger = deps.logger;
  }

  async isEnabled(guildId: string, moduleName: string): Promise<boolean> {
    const enabled = await this.#enabledModules(guildId);
    return enabled.has(moduleName);
  }

  async setEnabled(guildId: string, moduleName: string, enabled: boolean): Promise<void> {
    await this.#db.moduleState.upsert(guildId, moduleName, enabled);
    await this.#redis.del(ModuleStateService.cacheKey(guildId));
  }

  async #enabledModules(guildId: string): Promise<Set<string>> {
    const key = ModuleStateService.cacheKey(guildId);

    const cached = await this.#redis.get(key);
    if (cached !== null) {
      try {
        const names = JSON.parse(cached) as unknown;
        if (Array.isArray(names) && names.every((n) => typeof n === 'string')) {
          return new Set(names);
        }
        throw new Error('forme inattendue');
      } catch {
        this.#logger.warn({ guildId }, "Cache d'état des modules illisible, relecture en base");
      }
    }

    const names = await this.#db.moduleState.listEnabled(guildId);
    await this.#redis.set(key, JSON.stringify(names), 'EX', CACHE_TTL_SECONDS);
    return new Set(names);
  }
}
