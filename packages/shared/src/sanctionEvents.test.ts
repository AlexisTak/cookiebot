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
    const parsed = parseSanctionCreated(serializeSanctionCreated({ shardIndex: 2, sanction: warn }));
    expect(parsed.sanction.expiresAt).toBeNull();
    expect(parsed.shardIndex).toBe(2);
  });

  it('rejette un createdAt illisible', () => {
    const raw = JSON.stringify({ shardIndex: 0, sanction: { ...mute, createdAt: 'pas-une-date' } });
    expect(() => parseSanctionCreated(raw)).toThrow(/createdAt illisible/);
  });

  it('rejette un payload sans shardIndex', () => {
    expect(() => parseSanctionCreated(JSON.stringify({ sanction: mute }))).toThrow(/malformé/);
  });

  it('shardIndexForGuild est stable et borné par shardCount', () => {
    expect(shardIndexForGuild('12345678901234567', 1)).toBe(0);
    expect(shardIndexForGuild('12345678901234567', 4)).toBe(
      shardIndexForGuild('12345678901234567', 4),
    );
    expect(shardIndexForGuild('12345678901234567', 4)).toBeLessThan(4);
  });
});
