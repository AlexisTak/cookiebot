import { describe, expect, it } from 'vitest';
import { buildAntiraidDetectedEmbed, buildAntiraidResolvedEmbed } from './antiraidEmbeds.js';

describe('buildAntiraidDetectedEmbed', () => {
  it('inclut les compteurs de joins et de comptes récents', () => {
    const embed = buildAntiraidDetectedEmbed({
      shardIndex: 0,
      guildId: '12345678901234567',
      alertId: 'a1b2c3d4',
      joinCount: 12,
      youngCount: 9,
      windowSeconds: 30,
      detectedAt: 1_700_000_000_000,
    });
    const json = embed.toJSON();
    expect(JSON.stringify(json)).toContain('12');
    expect(JSON.stringify(json)).toContain('9');
    expect(JSON.stringify(json)).toContain('30');
    expect(JSON.stringify(json)).toContain('a1b2c3d4');
  });
});

describe('buildAntiraidResolvedEmbed', () => {
  it('inclut le modérateur, les compteurs, et l\'action', () => {
    const embed = buildAntiraidResolvedEmbed({
      shardIndex: 0,
      guildId: '12345678901234567',
      alertId: 'a1b2c3d4',
      action: 'ban',
      moderatorId: '12345678901234568',
      affected: 7,
      skipped: 2,
      resolvedAt: 1_700_000_060_000,
    });
    const json = embed.toJSON();
    expect(JSON.stringify(json)).toContain('12345678901234568');
    expect(JSON.stringify(json)).toContain('ban');
    expect(JSON.stringify(json)).toContain('a1b2c3d4');
    // affected + skipped rendus séparément.
    expect(JSON.stringify(json)).toMatch(/7/);
    expect(JSON.stringify(json)).toMatch(/2/);
  });
});
