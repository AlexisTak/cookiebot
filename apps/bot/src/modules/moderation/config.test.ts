import { describe, expect, it } from 'vitest';
import { moderationConfigSchema } from './config.js';

describe('moderationConfigSchema', () => {
  it('accepte null', () => {
    expect(moderationConfigSchema.parse({ mutedRoleId: null })).toEqual({
      mutedRoleId: null,
    });
  });

  it('accepte une snowflake 17 chiffres', () => {
    const sf = '12345678901234567';
    expect(moderationConfigSchema.parse({ mutedRoleId: sf })).toEqual({
      mutedRoleId: sf,
    });
  });

  it('accepte une snowflake 20 chiffres', () => {
    const sf = '12345678901234567890';
    expect(moderationConfigSchema.parse({ mutedRoleId: sf })).toEqual({
      mutedRoleId: sf,
    });
  });

  it.each([
    '1234567890123456',         // 16 chiffres (trop court)
    '123456789012345678901',    // 21 chiffres (trop long)
    'abc',
    '',
    '12345678901234567a',       // alphanumérique
    '12 345678901234567',       // espace
  ])('rejette %j', (sf) => {
    expect(() => moderationConfigSchema.parse({ mutedRoleId: sf })).toThrow();
  });
});
