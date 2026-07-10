// apps/bot/src/modules/antiraid/config.test.ts
import { GuildVerificationLevel } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { antiraidConfigSchema, antiraidDefaultConfig } from './config.js';

describe('antiraidConfigSchema', () => {
  it("remplit tous les défauts à partir d'un objet vide", () => {
    const parsed = antiraidConfigSchema.parse({});
    expect(parsed.alertChannelId).toBeNull();
    expect(parsed.joinWindowSeconds).toBe(30);
    expect(parsed.joinThreshold).toBe(10);
    expect(parsed.youngAccountHours).toBe(24);
    expect(parsed.youngAccountRatio).toBe(0.7);
    expect(parsed.alertCooldownSeconds).toBe(300);
    expect(parsed.maxBatchSize).toBe(50);
    expect(parsed.normalVerificationLevel).toBe(GuildVerificationLevel.Medium);
  });

  it('valide le defaultConfig tel quel', () => {
    expect(() => antiraidConfigSchema.parse(antiraidDefaultConfig)).not.toThrow();
  });

  it('rejette un alertChannelId non snowflake', () => {
    expect(() => antiraidConfigSchema.parse({ alertChannelId: '123' })).toThrow();
  });

  it('accepte un alertChannelId null', () => {
    expect(antiraidConfigSchema.parse({ alertChannelId: null }).alertChannelId).toBeNull();
  });

  it('rejette alertCooldownSeconds = 0 (Redis refuse EX 0)', () => {
    expect(() => antiraidConfigSchema.parse({ alertCooldownSeconds: 0 })).toThrow();
  });

  it('accepte alertCooldownSeconds = 1', () => {
    expect(antiraidConfigSchema.parse({ alertCooldownSeconds: 1 }).alertCooldownSeconds).toBe(1);
  });

  it('rejette un ratio hors [0,1]', () => {
    expect(() => antiraidConfigSchema.parse({ youngAccountRatio: 1.5 })).toThrow();
    expect(() => antiraidConfigSchema.parse({ youngAccountRatio: -0.1 })).toThrow();
  });

  it('rejette un joinThreshold < 2', () => {
    expect(() => antiraidConfigSchema.parse({ joinThreshold: 1 })).toThrow();
  });

  it('rejette un maxBatchSize > 100', () => {
    expect(() => antiraidConfigSchema.parse({ maxBatchSize: 101 })).toThrow();
  });
});
