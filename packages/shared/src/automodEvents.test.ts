import { describe, expect, it } from 'vitest';
import {
  AUTOMOD_FIRED_CHANNEL,
  parseAutomodFired,
  serializeAutomodFired,
  type AutomodFiredPayload,
} from './automodEvents.js';

const valid: AutomodFiredPayload = {
  shardIndex: 0,
  guildId: '123456789012345678',
  userId: '234567890123456789',
  channelId: '345678901234567890',
  messageId: '456789012345678901',
  outcomes: [{ rule: 'massMention', severity: 'medium', reason: '7 mentions' }],
  timestamp: 1_700_000_000_000,
};

describe('automodEvents', () => {
  it('expose le nom de canal attendu', () => {
    expect(AUTOMOD_FIRED_CHANNEL).toBe('cookiebot:automod:fired');
  });

  it('fait un aller-retour sans perte', () => {
    expect(parseAutomodFired(serializeAutomodFired(valid))).toEqual(valid);
  });

  it('accepte un channelId null', () => {
    const payload = { ...valid, channelId: null };
    expect(parseAutomodFired(serializeAutomodFired(payload)).channelId).toBeNull();
  });

  it('rejette un payload sans outcomes', () => {
    expect(() => parseAutomodFired(JSON.stringify({ ...valid, outcomes: [] }))).toThrow(/automod/);
  });

  it('rejette un shardIndex négatif', () => {
    expect(() => parseAutomodFired(JSON.stringify({ ...valid, shardIndex: -1 }))).toThrow(
      /automod/,
    );
  });

  it('rejette un JSON illisible', () => {
    expect(() => parseAutomodFired('{pas du json')).toThrow();
  });
});
