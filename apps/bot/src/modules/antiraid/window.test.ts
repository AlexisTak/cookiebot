// apps/bot/src/modules/antiraid/window.test.ts
import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { recordJoin, tryAcquireAlertCooldown } from './window.js';

/** Simule un `multi()` chaînable dont `exec()` rend le tableau ioredis. */
function makeRedis(zrangeResult: string[]) {
  const chain = {
    zremrangebyscore: vi.fn().mockReturnThis(),
    zadd: vi.fn().mockReturnThis(),
    zrange: vi.fn().mockReturnThis(),
    expire: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([
      [null, 0],
      [null, 1],
      [null, zrangeResult],
      [null, 1],
    ]),
  };
  const redis = { multi: vi.fn().mockReturnValue(chain), set: vi.fn() };
  return { redis: redis as unknown as Redis, chain, raw: redis };
}

describe('recordJoin', () => {
  it("n'émet qu'une seule pipeline par join", async () => {
    const { redis, raw, chain } = makeRedis(['1', '2']);
    await recordJoin(redis, 'g-1', '2', 1000, 30);
    expect(raw.multi).toHaveBeenCalledTimes(1);
    expect(chain.exec).toHaveBeenCalledTimes(1);
  });

  it('évince les joins sortis de la fenêtre avant de compter', async () => {
    const { redis, chain } = makeRedis(['2']);
    await recordJoin(redis, 'g-1', '2', 100_000, 30);
    expect(chain.zremrangebyscore).toHaveBeenCalledWith('antiraid:joins:g-1', 0, 100_000 - 30_000);
  });

  it('ajoute le join courant avec son horodatage en score', async () => {
    const { redis, chain } = makeRedis(['2']);
    await recordJoin(redis, 'g-1', '2', 1000, 30);
    expect(chain.zadd).toHaveBeenCalledWith('antiraid:joins:g-1', 1000, '2');
  });

  it('pose un TTL de deux fenêtres pour que la clé se nettoie seule', async () => {
    const { redis, chain } = makeRedis(['2']);
    await recordJoin(redis, 'g-1', '2', 1000, 30);
    expect(chain.expire).toHaveBeenCalledWith('antiraid:joins:g-1', 60);
  });

  it('retourne les IDs encore dans la fenêtre', async () => {
    const { redis } = makeRedis(['1', '2', '3']);
    await expect(recordJoin(redis, 'g-1', '3', 1000, 30)).resolves.toEqual(['1', '2', '3']);
  });

  it('retourne un tableau vide si la transaction est avortée', async () => {
    const { redis, chain } = makeRedis([]);
    chain.exec.mockResolvedValue(null);
    await expect(recordJoin(redis, 'g-1', '1', 1000, 30)).resolves.toEqual([]);
  });

  it('lève si une commande de la pipeline a échoué', async () => {
    const { redis, chain } = makeRedis([]);
    chain.exec.mockResolvedValue([[new Error('WRONGTYPE'), null]]);
    await expect(recordJoin(redis, 'g-1', '1', 1000, 30)).rejects.toThrow(/WRONGTYPE/);
  });
});

describe('tryAcquireAlertCooldown', () => {
  it('rend true quand la clé est posée (première alerte)', async () => {
    const redis = { set: vi.fn().mockResolvedValue('OK') } as unknown as Redis;
    await expect(tryAcquireAlertCooldown(redis, 'g-1', 300)).resolves.toBe(true);
  });

  it('rend false quand la clé existe déjà (cooldown actif)', async () => {
    const redis = { set: vi.fn().mockResolvedValue(null) } as unknown as Redis;
    await expect(tryAcquireAlertCooldown(redis, 'g-1', 300)).resolves.toBe(false);
  });

  it('utilise SET NX EX', async () => {
    const set = vi.fn().mockResolvedValue('OK');
    await tryAcquireAlertCooldown({ set } as unknown as Redis, 'g-1', 300);
    expect(set).toHaveBeenCalledWith('antiraid:cooldown:g-1', '1', 'EX', 300, 'NX');
  });
});
