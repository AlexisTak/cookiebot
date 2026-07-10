import type { Sanction } from '@cookiebot/shared';
import { describe, expect, it } from 'vitest';
import { buildHistoryEmbed } from './history.js';

const USER_ID = '400000000000000000';
const MOD_ID = '300000000000000000';

const warn: Sanction = {
  id: 'snc_1',
  guildId: '900000000000000000',
  userId: USER_ID,
  moderatorId: MOD_ID,
  type: 'warn',
  reason: 'spam',
  durationSeconds: null,
  deleteMessageDays: null,
  createdAt: new Date('2026-07-01T12:00:00.000Z'),
  expiresAt: null,
};

describe('buildHistoryEmbed', () => {
  it('dit « aucune sanction » sur une liste vide', () => {
    const embed = buildHistoryEmbed(USER_ID, []).toJSON();
    expect(embed.description).toContain('Aucune sanction');
    expect(embed.fields ?? []).toHaveLength(0);
  });

  it('liste une sanction avec son type, sa date et son modérateur', () => {
    const embed = buildHistoryEmbed(USER_ID, [warn]).toJSON();
    const field = embed.fields?.[0];
    expect(field?.name).toContain('avertissement');
    expect(field?.value).toContain(`<@${MOD_ID}>`);
    expect(field?.value).toContain('spam');
  });

  // Le motif est borné à 500 caractères par le zod, mais un field d'embed
  // Discord ne peut pas dépasser 1024 : on tronque, on ne fait pas confiance.
  it('tronque un motif très long', () => {
    const long = { ...warn, reason: 'x'.repeat(500) };
    const embed = buildHistoryEmbed(USER_ID, [long]).toJSON();
    expect(embed.fields?.[0]?.value.length ?? 0).toBeLessThan(1024);
  });

  it('gère les 4 types de sanction, mute compris', () => {
    const types = ['warn', 'mute', 'kick', 'ban'] as const;
    const sanctions = types.map((type) => ({ ...warn, type }));
    const embed = buildHistoryEmbed(USER_ID, sanctions).toJSON();
    expect(embed.fields).toHaveLength(4);
    expect(embed.fields?.map((f) => f.name.split(' —')[0])).toEqual([
      'avertissement',
      'mute',
      'expulsion',
      'bannissement',
    ]);
  });
});
