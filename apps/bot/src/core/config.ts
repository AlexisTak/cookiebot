import type { Module, ModuleConfigAccessor } from '@cookiebot/shared';
import type { Db } from '@cookiebot/shared';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

const CACHE_TTL_SECONDS = 300;

export interface ConfigServiceDeps {
  db: Db;
  /** Connexion pour get/set/del/publish. */
  redis: Redis;
  /** Connexion dédiée au mode subscribe. Voir lib/redis.ts. */
  subscriber: Redis;
  logger: Logger;
}

interface InvalidationMessage {
  guildId: string;
  moduleName: string;
}

/**
 * Lecture et écriture de la config par serveur et par module.
 *
 * Le contenu de `guild_config.config` est une colonne `jsonb` : aucune
 * contrainte SQL ne garantit sa forme. Le parse zod à CHAQUE lecture est
 * donc obligatoire, et un contenu invalide retombe sur `defaultConfig`
 * plutôt que de faire tomber le module. C'est ce qui rend une migration
 * de schéma de config non bloquante.
 */
export class ConfigService {
  static readonly INVALIDATION_CHANNEL = 'cookiebot:config:invalidate';

  static cacheKey(guildId: string, moduleName: string): string {
    return `cookiebot:guildcfg:${guildId}:${moduleName}`;
  }

  readonly #db: Db;
  readonly #redis: Redis;
  readonly #subscriber: Redis;
  readonly #logger: Logger;

  constructor(deps: ConfigServiceDeps) {
    this.#db = deps.db;
    this.#redis = deps.redis;
    this.#subscriber = deps.subscriber;
    this.#logger = deps.logger;
  }

  /**
   * S'abonne aux invalidations émises par les autres process (le dashboard).
   * Le bot et le dashboard sont deux process distincts : ils ne partagent pas
   * de mémoire, seulement Redis.
   */
  async listen(): Promise<void> {
    await this.#subscriber.subscribe(ConfigService.INVALIDATION_CHANNEL);
    this.#subscriber.on('message', (channel: string, payload: string) => {
      if (channel !== ConfigService.INVALIDATION_CHANNEL) return;
      let message: InvalidationMessage;
      try {
        message = JSON.parse(payload) as InvalidationMessage;
      } catch {
        this.#logger.warn({ channel }, "Payload d'invalidation illisible, ignoré");
        return;
      }
      void this.#redis
        .del(ConfigService.cacheKey(message.guildId, message.moduleName))
        .catch((error: unknown) => {
          this.#logger.error({ error, ...message }, 'Échec de la purge du cache de config');
        });
    });
  }

  /**
   * Renvoie un accesseur lié à ce module et à lui seul.
   * Aucune méthode de l'accesseur ne prend de `moduleName` : un module ne peut
   * pas atteindre la config d'un autre.
   */
  forModule<TConfig>(module: Module<TConfig>): ModuleConfigAccessor<TConfig> {
    return {
      get: (guildId) => this.#get(module, guildId),
      set: (guildId, patch) => this.#set(module, guildId, patch),
    };
  }

  async #get<TConfig>(module: Module<TConfig>, guildId: string): Promise<TConfig> {
    const key = ConfigService.cacheKey(guildId, module.name);

    const cached = await this.#redis.get(key);
    if (cached !== null) {
      const parsed = this.#parse(module, this.#tryJson(cached), guildId, 'cache');
      if (parsed !== null) return parsed;
      // Cache corrompu : on tombe volontairement vers la lecture en base.
    }

    const raw = await this.#db.guildConfig.find(guildId, module.name);
    if (raw === null) return module.defaultConfig;

    const parsed = this.#parse(module, raw, guildId, 'base');
    if (parsed === null) return module.defaultConfig;

    await this.#redis.set(key, JSON.stringify(parsed), 'EX', CACHE_TTL_SECONDS);
    return parsed;
  }

  async #set<TConfig>(
    module: Module<TConfig>,
    guildId: string,
    patch: Partial<TConfig>,
  ): Promise<void> {
    const current = await this.#get(module, guildId);
    const merged = { ...current, ...patch };

    // Valider AVANT d'écrire : une config invalide ne doit jamais atteindre la base.
    const next = module.configSchema.parse(merged);

    await this.#db.guildConfig.upsert(guildId, module.name, next);

    await this.#redis.del(ConfigService.cacheKey(guildId, module.name));
    await this.#redis.publish(
      ConfigService.INVALIDATION_CHANNEL,
      JSON.stringify({ guildId, moduleName: module.name } satisfies InvalidationMessage),
    );
  }

  #tryJson(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  /** Renvoie la config validée, ou `null` si le contenu est invalide. */
  #parse<TConfig>(
    module: Module<TConfig>,
    raw: unknown,
    guildId: string,
    source: 'cache' | 'base',
  ): TConfig | null {
    const result = module.configSchema.safeParse(raw);
    if (result.success) return result.data;

    this.#logger.warn(
      {
        module: module.name,
        guildId,
        source,
        issues: result.error.issues.map((i) => i.path.join('.')),
      },
      'Config invalide, retour à defaultConfig',
    );
    return null;
  }
}
