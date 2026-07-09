import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ModuleStateService } from './state.js';

/**
 * Faux Redis à mémoire : `set` doit alimenter `get`, sinon le test
 * « une seule lecture base par guild » ne peut pas passer — c'est
 * précisément le cache qu'on vérifie.
 */
function makeDeps() {
  const store = new Map<string, string>();
  const db = {
    moduleState: {
      listEnabled: vi.fn().mockResolvedValue([]),
      upsert: vi.fn().mockResolvedValue(undefined),
    },
  };
  const redis = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (key: string) => {
      store.delete(key);
      return 1;
    }),
  };
  const logger = { warn: vi.fn(), error: vi.fn(), debug: vi.fn(), info: vi.fn() };
  return { store, db, redis, logger };
}

let deps: ReturnType<typeof makeDeps>;
let service: ModuleStateService;

beforeEach(() => {
  deps = makeDeps();
  service = new ModuleStateService(deps as never as ConstructorParameters<typeof ModuleStateService>[0]);
});

describe('ModuleStateService.isEnabled', () => {
  it('un module absent de la base est désactivé', async () => {
    expect(await service.isEnabled('g1', 'ping')).toBe(false);
  });

  it('lit la liste des modules actifs depuis la base une seule fois par guild', async () => {
    deps.db.moduleState.listEnabled.mockResolvedValue(['ping', 'automod']);

    expect(await service.isEnabled('g1', 'ping')).toBe(true);
    expect(await service.isEnabled('g1', 'automod')).toBe(true);
    expect(deps.db.moduleState.listEnabled).toHaveBeenCalledTimes(1);
  });

  it('cache hit : ne touche pas la base', async () => {
    deps.store.set(ModuleStateService.cacheKey('g1'), JSON.stringify(['ping']));

    expect(await service.isEnabled('g1', 'ping')).toBe(true);
    expect(deps.db.moduleState.listEnabled).not.toHaveBeenCalled();
  });

  it('cache corrompu : relit la base sans lever', async () => {
    deps.store.set(ModuleStateService.cacheKey('g1'), 'pas du json');
    deps.db.moduleState.listEnabled.mockResolvedValue(['ping']);

    expect(await service.isEnabled('g1', 'ping')).toBe(true);
    expect(deps.logger.warn).toHaveBeenCalled();
  });
});

describe('ModuleStateService.setEnabled', () => {
  it('écrit en base et purge le cache de la guild', async () => {
    await service.setEnabled('g1', 'ping', true);

    expect(deps.db.moduleState.upsert).toHaveBeenCalledWith('g1', 'ping', true);
    expect(deps.redis.del).toHaveBeenCalledWith(ModuleStateService.cacheKey('g1'));
  });

  it('un isEnabled qui suit un setEnabled voit la nouvelle valeur', async () => {
    deps.db.moduleState.listEnabled.mockResolvedValue(['ping']);

    await service.setEnabled('g1', 'ping', true);

    expect(await service.isEnabled('g1', 'ping')).toBe(true);
  });
});
