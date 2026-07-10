import { describe, expect, it } from 'vitest';
import type { Sanction } from './db.js';
import {
  SANCTIONS_CHANNEL,
  parseSanctionCreated,
  serializeSanctionCreated,
  shardIndexForGuild,
} from './sanctionEvents.js';

const mute: Sanction = {
  id: 'snc_1',
  guildId: '12345678901234567',
  userId: '22345678901234567',
  moderatorId: '32345678901234567',
  type: 'mute',
  reason: 'spam',
  durationSeconds: 3600,
  deleteMessageDays: null,
  createdAt: new Date('2026-07-10T12:00:00.000Z'),
  expiresAt: new Date('2026-07-10T13:00:00.000Z'),
};

describe('sanctionEvents', () => {
  it('expose le nom de channel attendu par le subscriber', () => {
    expect(SANCTIONS_CHANNEL).toBe('cookiebot:sanctions:created');
  });

  it('round-trip : les Date survivent à la sérialisation', () => {
    const parsed = parseSanctionCreated(
      serializeSanctionCreated({ shardIndex: 0, sanction: mute }),
    );
    expect(parsed.sanction.createdAt).toBeInstanceOf(Date);
    expect(parsed.sanction.expiresAt).toBeInstanceOf(Date);
    expect(parsed).toEqual({ shardIndex: 0, sanction: mute });
  });

  it('round-trip : expiresAt null reste null', () => {
    const warn: Sanction = { ...mute, type: 'warn', durationSeconds: null, expiresAt: null };
    const parsed = parseSanctionCreated(
      serializeSanctionCreated({ shardIndex: 2, sanction: warn }),
    );
    expect(parsed.sanction.expiresAt).toBeNull();
    expect(parsed.shardIndex).toBe(2);
  });

  it('round-trip : les variantes kick et ban', () => {
    const kick: Sanction = { ...mute, type: 'kick', durationSeconds: null, expiresAt: null };
    const ban: Sanction = {
      ...mute,
      type: 'ban',
      durationSeconds: null,
      deleteMessageDays: 7,
      expiresAt: null,
    };
    for (const sanction of [kick, ban]) {
      expect(parseSanctionCreated(serializeSanctionCreated({ shardIndex: 0, sanction }))).toEqual({
        shardIndex: 0,
        sanction,
      });
    }
  });

  it('rejette un createdAt illisible', () => {
    const raw = JSON.stringify({ shardIndex: 0, sanction: { ...mute, createdAt: 'pas-une-date' } });
    expect(() => parseSanctionCreated(raw)).toThrow(/malformé/);
  });

  it('rejette un payload sans shardIndex', () => {
    expect(() => parseSanctionCreated(JSON.stringify({ sanction: mute }))).toThrow(/malformé/);
  });

  // `satisfies` et `as` sont statiques : seule une validation runtime arrête
  // un `type` inconnu avant qu'il n'atteigne le `switch` de buildSanctionEmbed.
  it('rejette un type de sanction inconnu', () => {
    const raw = JSON.stringify({ shardIndex: 0, sanction: { ...mute, type: 'banane' } });
    expect(() => parseSanctionCreated(raw)).toThrow(/malformé/);
  });

  it('rejette une sanction null (typeof null === "object")', () => {
    expect(() => parseSanctionCreated(JSON.stringify({ shardIndex: 0, sanction: null }))).toThrow(
      /malformé/,
    );
  });

  it.each(['id', 'guildId', 'userId', 'moderatorId', 'reason'])(
    'rejette une sanction sans %s',
    (field) => {
      const sanction: Record<string, unknown> = { ...mute };
      delete sanction[field];
      expect(() => parseSanctionCreated(JSON.stringify({ shardIndex: 0, sanction }))).toThrow(
        /malformé/,
      );
    },
  );

  it('shardIndexForGuild est stable et borné par shardCount', () => {
    expect(shardIndexForGuild('12345678901234567', 1)).toBe(0);
    expect(shardIndexForGuild('12345678901234567', 4)).toBe(
      shardIndexForGuild('12345678901234567', 4),
    );
    expect(shardIndexForGuild('12345678901234567', 4)).toBeLessThan(4);
  });
});
