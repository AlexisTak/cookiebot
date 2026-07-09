import { describe, expect, it } from 'vitest';
import {
  modLogsConfigSchema,
  modLogsDefaultConfig,
  type ModLogsConfig,
} from './modLogs.js';

describe('modLogsConfigSchema', () => {
  it('accepte un logChannelId snowflake valide (17 chiffres)', () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: '12345678901234567' });
    expect(result.success).toBe(true);
  });

  it("rejette un logChannelId trop court (< 17 chiffres)", () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: '1234567890123456' });
    expect(result.success).toBe(false);
  });

  it("rejette un logChannelId trop long (> 20 chiffres)", () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: '123456789012345678901' });
    expect(result.success).toBe(false);
  });

  it('rejette un logChannelId contenant des lettres', () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: '1234567890123456a' });
    expect(result.success).toBe(false);
  });

  it('accepte logChannelId: null', () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: null });
    expect(result.success).toBe(true);
  });

  it("rejette logChannelId: ''", () => {
    const result = modLogsConfigSchema.safeParse({ logChannelId: '' });
    expect(result.success).toBe(false);
  });

  it('defaultConfig est conforme au schéma', () => {
    const result = modLogsConfigSchema.safeParse(modLogsDefaultConfig);
    expect(result.success).toBe(true);
  });

  it('round-trip JSON sur defaultConfig', () => {
    const json = JSON.stringify(modLogsDefaultConfig);
    const parsed = modLogsConfigSchema.safeParse(JSON.parse(json));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual<ModLogsConfig>(modLogsDefaultConfig);
    }
  });
});
