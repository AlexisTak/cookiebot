// apps/bot/src/modules/automod/config.test.ts
import { describe, expect, it } from 'vitest';
import { automodConfigSchema, automodDefaultConfig } from './config.js';

describe('automodConfigSchema', () => {
  it("valide un objet vide (tous les défauts s'appliquent)", () => {
    const parsed = automodConfigSchema.parse({});
    expect(parsed.bypassRoleIds).toEqual([]);
    expect(parsed.disabledChannels).toEqual([]);
    expect(parsed.rules.massMention).toBe(true);
    expect(parsed.mute.enabled).toBe(true);
    expect(parsed.mute.duration).toBe('15m');
    expect(parsed.scamLinkPatterns).toEqual([]);
  });

  it('valide le defaultConfig tel quel', () => {
    expect(() => automodConfigSchema.parse(automodDefaultConfig)).not.toThrow();
  });

  it('rejette un snowflake invalide dans bypassRoleIds', () => {
    expect(() => automodConfigSchema.parse({ bypassRoleIds: ['123'] })).toThrow();
  });

  it('rejette un snowflake invalide dans disabledChannels', () => {
    expect(() => automodConfigSchema.parse({ disabledChannels: ['abc'] })).toThrow();
  });

  it('rejette une durée de mute mal formée', () => {
    expect(() => automodConfigSchema.parse({ mute: { duration: 'forever' } })).toThrow();
  });

  it.each(['5s', '10m', '2h', '7d'])('accepte la durée %s', (duration) => {
    expect(() => automodConfigSchema.parse({ mute: { duration } })).not.toThrow();
  });

  it('accepte une liste custom de patterns scamLink', () => {
    const parsed = automodConfigSchema.parse({
      scamLinkPatterns: ['malicious\\.example', 'phish[0-9]+\\.com'],
    });
    expect(parsed.scamLinkPatterns).toHaveLength(2);
  });

  it('rejette un pattern vide', () => {
    expect(() => automodConfigSchema.parse({ scamLinkPatterns: [''] })).toThrow();
  });

  it('rejette un pattern > 200 chars', () => {
    const longPattern = 'a'.repeat(201);
    expect(() => automodConfigSchema.parse({ scamLinkPatterns: [longPattern] })).toThrow();
  });

  it('rejette un pattern qui ne compile pas comme regex', () => {
    // Sans cette validation, la règle avalerait la regex morte en silence et ne
    // se déclencherait jamais, sans que l'admin en soit informé.
    expect(() => automodConfigSchema.parse({ scamLinkPatterns: ['[unclosed'] })).toThrow();
    expect(() => automodConfigSchema.parse({ scamLinkPatterns: ['a{2,1}'] })).toThrow();
  });

  it('accepte un pattern regex valide', () => {
    const parsed = automodConfigSchema.parse({ scamLinkPatterns: ['free-nitro\\.[a-z]+'] });
    expect(parsed.scamLinkPatterns).toEqual(['free-nitro\\.[a-z]+']);
  });

  it('accepte désactiver une règle spécifique', () => {
    const parsed = automodConfigSchema.parse({
      rules: { massMention: false, massCaps: true },
    });
    expect(parsed.rules.massMention).toBe(false);
    expect(parsed.rules.massCaps).toBe(true);
  });
});
