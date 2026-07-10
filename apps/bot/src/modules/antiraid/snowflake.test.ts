import { describe, expect, it } from 'vitest';
import { accountAgeMs, accountCreatedAt } from './snowflake.js';

const HOUR_MS = 3_600_000;

describe('accountCreatedAt', () => {
  it('décode l\'exemple documenté par Discord', () => {
    expect(accountCreatedAt('175928847299117063').toISOString()).toBe('2016-04-30T11:18:25.796Z');
  });

  it('décode un ID plus récent', () => {
    // 2021-01-01T00:00:00.000Z -> ((1609459200000 - 1420070400000) << 22)
    const id = ((1_609_459_200_000n - 1_420_070_400_000n) << 22n).toString();
    expect(accountCreatedAt(id).toISOString()).toBe('2021-01-01T00:00:00.000Z');
  });
});

describe('accountAgeMs', () => {
  it('rend l\'âge en millisecondes', () => {
    const created = 1_609_459_200_000;
    const id = ((BigInt(created) - 1_420_070_400_000n) << 22n).toString();
    expect(accountAgeMs(id, created + 5 * HOUR_MS)).toBe(5 * HOUR_MS);
  });

  it('distingue 23 h 59 de 24 h 01 (borne du seuil « compte récent »)', () => {
    const created = 1_609_459_200_000;
    const id = ((BigInt(created) - 1_420_070_400_000n) << 22n).toString();
    expect(accountAgeMs(id, created + 24 * HOUR_MS - 60_000)).toBeLessThan(24 * HOUR_MS);
    expect(accountAgeMs(id, created + 24 * HOUR_MS + 60_000)).toBeGreaterThan(24 * HOUR_MS);
  });
});
