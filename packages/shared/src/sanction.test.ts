import { describe, expect, it } from 'vitest';
import { createSanctionSchema } from './sanction.js';

describe('createSanctionSchema', () => {
  it('accepte un warn valide', () => {
    const result = createSanctionSchema.parse({
      id: 'sanction-1',
      guildId: 'guild-1',
      userId: 'user-1',
      moderatorId: 'mod-1',
      type: 'warn',
      reason: 'spam',
    });
    expect(result.type).toBe('warn');
  });

  it('accepte un mute avec durationSeconds dans [1, 31536000]', () => {
    const result = createSanctionSchema.parse({
      id: 'sanction-1',
      guildId: 'guild-1',
      userId: 'user-1',
      moderatorId: 'mod-1',
      type: 'mute',
      reason: 'flood',
      durationSeconds: 3600,
      expiresAt: new Date('2026-07-09T12:00:00Z'),
    });
    expect(result.type).toBe('mute');
    if (result.type === 'mute') {
      expect(result.durationSeconds).toBe(3600);
    }
  });

  it('rejette un mute sans durationSeconds', () => {
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'mute',
        reason: 'flood',
        expiresAt: new Date('2026-07-09T12:00:00Z'),
      }),
    ).toThrow();
  });

  it('rejette un mute avec durationSeconds = 0', () => {
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'mute',
        reason: 'flood',
        durationSeconds: 0,
        expiresAt: new Date('2026-07-09T12:00:00Z'),
      }),
    ).toThrow();
  });

  it('rejette un mute avec durationSeconds > 31536000', () => {
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'mute',
        reason: 'flood',
        durationSeconds: 31_536_001,
        expiresAt: new Date('2027-07-10T12:00:00Z'),
      }),
    ).toThrow();
  });

  it('accepte un kick sans extras', () => {
    const result = createSanctionSchema.parse({
      id: 'sanction-1',
      guildId: 'guild-1',
      userId: 'user-1',
      moderatorId: 'mod-1',
      type: 'kick',
      reason: 'trouble',
    });
    expect(result.type).toBe('kick');
  });

  it('accepte un ban avec deleteMessageDays = 0 (cas légitime)', () => {
    const result = createSanctionSchema.parse({
      id: 'sanction-1',
      guildId: 'guild-1',
      userId: 'user-1',
      moderatorId: 'mod-1',
      type: 'ban',
      reason: 'scam',
      deleteMessageDays: 0,
    });
    expect(result.type).toBe('ban');
    if (result.type === 'ban') {
      expect(result.deleteMessageDays).toBe(0);
    }
  });

  it('rejette un ban avec deleteMessageDays = 8', () => {
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'ban',
        reason: 'scam',
        deleteMessageDays: 8,
      }),
    ).toThrow();
  });

  it('rejette un reason vide', () => {
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'warn',
        reason: '',
      }),
    ).toThrow();
  });

  it('rejette un reason de 501 caractères', () => {
    const longReason = 'a'.repeat(501);
    expect(() =>
      createSanctionSchema.parse({
        id: 'sanction-1',
        guildId: 'guild-1',
        userId: 'user-1',
        moderatorId: 'mod-1',
        type: 'warn',
        reason: longReason,
      }),
    ).toThrow();
  });
});
