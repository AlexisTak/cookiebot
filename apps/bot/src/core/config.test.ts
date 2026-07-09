import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ConfigService } from './config.js';

const schema = z.object({ greeting: z.string(), times: z.number().int() });
type Config = z.infer<typeof schema>;

const testModule = {
  name: 'demo',
  description: 'demo',
  configSchema: schema,
  defaultConfig: { greeting: 'hello', times: 1 } satisfies Config,
};

function makeDeps() {
  const db = {
    guildConfig: {
      find: vi.fn(),
      upsert: vi.fn().mockResolvedValue(undefined),
    },
  };
  const redis = {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
    del: vi.fn().mockResolvedValue(1),
    publish: vi.fn().mockResolvedValue(1),
  };
  const subscriber = {
    subscribe: vi.fn().mockResolvedValue(1),
    on: vi.fn(),
  };
  const logger = {
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    child: vi.fn(),
  };
  logger.child.mockReturnValue(logger);
  return { db, redis, subscriber, logger };
}

let deps: ReturnType<typeof makeDeps>;
let service: ConfigService;

beforeEach(() => {
  deps = makeDeps();
  service = new ConfigService(deps as never as ConstructorParameters<typeof ConfigService>[0]);
});

describe('ConfigService.get', () => {
  it('cache hit : renvoie la valeur Redis sans toucher la base', async () => {
    deps.redis.get.mockResolvedValue(JSON.stringify({ greeting: 'salut', times: 3 }));

    const config = await service.forModule(testModule).get('guild-1');

    expect(config).toEqual({ greeting: 'salut', times: 3 });
    expect(deps.db.guildConfig.find).not.toHaveBeenCalled();
  });

  it('cache miss : lit la base puis remplit le cache', async () => {
    deps.db.guildConfig.find.mockResolvedValue({ greeting: 'bonjour', times: 2 });

    const config = await service.forModule(testModule).get('guild-1');

    expect(config).toEqual({ greeting: 'bonjour', times: 2 });
    expect(deps.redis.set).toHaveBeenCalledWith(
      ConfigService.cacheKey('guild-1', 'demo'),
      JSON.stringify({ greeting: 'bonjour', times: 2 }),
      'EX',
      300,
    );
  });

  it('aucune ligne en base : renvoie defaultConfig', async () => {
    deps.db.guildConfig.find.mockResolvedValue(null);

    const config = await service.forModule(testModule).get('guild-1');

    expect(config).toEqual({ greeting: 'hello', times: 1 });
  });

  it('JSON invalide en base : journalise un warn et retombe sur defaultConfig', async () => {
    deps.db.guildConfig.find.mockResolvedValue({ greeting: 'bonjour', times: 'pas-un-nombre' });

    const config = await service.forModule(testModule).get('guild-1');

    expect(config).toEqual({ greeting: 'hello', times: 1 });
    expect(deps.logger.warn).toHaveBeenCalled();
  });

  it('JSON invalide en cache : ignore le cache et relit la base', async () => {
    deps.redis.get.mockResolvedValue('{ceci nest pas du json');
    deps.db.guildConfig.find.mockResolvedValue({ greeting: 'bonjour', times: 2 });

    const config = await service.forModule(testModule).get('guild-1');

    expect(config).toEqual({ greeting: 'bonjour', times: 2 });
    expect(deps.db.guildConfig.find).toHaveBeenCalled();
  });
});

describe('ConfigService.set', () => {
  it('fusionne le patch avec la config existante et valide le résultat', async () => {
    deps.db.guildConfig.find.mockResolvedValue({ greeting: 'bonjour', times: 2 });

    await service.forModule(testModule).set('guild-1', { times: 5 });

    expect(deps.db.guildConfig.upsert).toHaveBeenCalledWith(
      'guild-1',
      'demo',
      { greeting: 'bonjour', times: 5 },
    );
  });

  it('rejette un patch qui rend la config invalide', async () => {
    deps.db.guildConfig.find.mockResolvedValue(null);

    await expect(
      service.forModule(testModule).set('guild-1', { times: 1.5 }),
    ).rejects.toThrow();
    expect(deps.db.guildConfig.upsert).not.toHaveBeenCalled();
  });

  it('invalide le cache local et publie sur le canal', async () => {
    deps.db.guildConfig.find.mockResolvedValue(null);

    await service.forModule(testModule).set('guild-1', { times: 9 });

    expect(deps.redis.del).toHaveBeenCalledWith(ConfigService.cacheKey('guild-1', 'demo'));
    expect(deps.redis.publish).toHaveBeenCalledWith(
      ConfigService.INVALIDATION_CHANNEL,
      JSON.stringify({ guildId: 'guild-1', moduleName: 'demo' }),
    );
  });
});

describe('ConfigService.listen', () => {
  it("supprime la clé de cache à réception d'un message d'invalidation", async () => {
    await service.listen();

    expect(deps.subscriber.subscribe).toHaveBeenCalledWith(ConfigService.INVALIDATION_CHANNEL);

    const handler = deps.subscriber.on.mock.calls.find(([evt]) => evt === 'message')?.[1] as (
      channel: string,
      payload: string,
    ) => void;
    handler(
      ConfigService.INVALIDATION_CHANNEL,
      JSON.stringify({ guildId: 'guild-2', moduleName: 'demo' }),
    );

    expect(deps.redis.del).toHaveBeenCalledWith(ConfigService.cacheKey('guild-2', 'demo'));
  });

  it('ignore un payload illisible sans lever', async () => {
    await service.listen();
    const handler = deps.subscriber.on.mock.calls.find(([evt]) => evt === 'message')?.[1] as (
      channel: string,
      payload: string,
    ) => void;

    expect(() => handler(ConfigService.INVALIDATION_CHANNEL, 'pas du json')).not.toThrow();
    expect(deps.logger.warn).toHaveBeenCalled();
  });
});
