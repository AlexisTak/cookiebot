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
    expect(parsed.scamLinkBlocklist).toEqual([]);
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

  it('accepte une liste noire custom', () => {
    const parsed = automodConfigSchema.parse({
      scamLinkBlocklist: ['malicious.example', 'free-nitro.xyz'],
    });
    expect(parsed.scamLinkBlocklist).toHaveLength(2);
  });

  it('normalise les entrées (trim + lowercase)', () => {
    const parsed = automodConfigSchema.parse({ scamLinkBlocklist: ['  FREE-Nitro.XYZ  '] });
    expect(parsed.scamLinkBlocklist).toEqual(['free-nitro.xyz']);
  });

  it('déduplique les entrées après normalisation', () => {
    const parsed = automodConfigSchema.parse({
      scamLinkBlocklist: ['free-nitro.xyz', 'FREE-NITRO.XYZ', ' free-nitro.xyz '],
    });
    expect(parsed.scamLinkBlocklist).toEqual(['free-nitro.xyz']);
  });

  it('rejette une entrée vide', () => {
    expect(() => automodConfigSchema.parse({ scamLinkBlocklist: [''] })).toThrow();
  });

  it('rejette une entrée < 4 chars', () => {
    // `com` matcherait presque tous les messages : la règle supprime et mute,
    // donc une entrée trop large provoquerait un mute de masse.
    expect(() => automodConfigSchema.parse({ scamLinkBlocklist: ['com'] })).toThrow();
  });

  it('rejette une entrée > 200 chars', () => {
    expect(() => automodConfigSchema.parse({ scamLinkBlocklist: ['a'.repeat(201)] })).toThrow();
  });

  it('rejette une liste noire de plus de 50 entrées', () => {
    // Borne le coût de la boucle sur le chemin chaud (chaque message).
    const tooMany = Array.from({ length: 51 }, (_, i) => `entry-${i}.xyz`);
    expect(() => automodConfigSchema.parse({ scamLinkBlocklist: tooMany })).toThrow();
  });

  it('accepte désactiver une règle spécifique', () => {
    const parsed = automodConfigSchema.parse({
      rules: { massMention: false, massCaps: true },
    });
    expect(parsed.rules.massMention).toBe(false);
    expect(parsed.rules.massCaps).toBe(true);
  });
});
