// apps/bot/src/modules/antiraid/actions.test.ts
import { GuildVerificationLevel } from 'discord.js';
import type { Guild, GuildMember } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { ModerationError } from '../../lib/permissions.js';
import { banBatch, kickBatch, lockdownGuild, unlockGuild } from './actions.js';

vi.mock('../../lib/createSanction.js', () => ({ createSanction: vi.fn().mockResolvedValue({}) }));
vi.mock('../../lib/permissions.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/permissions.js')>();
  return { ...actual, assertCanModerate: vi.fn(), fetchTarget: vi.fn() };
});

const { assertCanModerate, fetchTarget } = await import('../../lib/permissions.js');
const mockedAssert = vi.mocked(assertCanModerate);
const mockedFetch = vi.mocked(fetchTarget);

function makeGuild(level: GuildVerificationLevel, features: string[] = []): Guild {
  return {
    id: '123456789012345678',
    name: 'Test',
    verificationLevel: level,
    features,
    setVerificationLevel: vi.fn().mockResolvedValue(undefined),
    disableInvites: vi.fn().mockResolvedValue(undefined),
    members: { ban: vi.fn().mockResolvedValue(undefined) },
  } as unknown as Guild;
}

function makeCtx() {
  return {
    db: { guild: { upsert: vi.fn().mockResolvedValue(undefined) } },
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
    redis: {},
    client: {},
    config: { get: vi.fn(), set: vi.fn() },
  } as never;
}

describe('lockdownGuild', () => {
  it('monte le niveau de vérification à High', async () => {
    const guild = makeGuild(GuildVerificationLevel.Low);
    await lockdownGuild(guild, 'raid');
    expect(guild.setVerificationLevel).toHaveBeenCalledWith(GuildVerificationLevel.High, 'raid');
  });

  it("n'ABAISSE jamais un serveur déjà en VeryHigh", async () => {
    const guild = makeGuild(GuildVerificationLevel.VeryHigh);
    await lockdownGuild(guild, 'raid');
    expect(guild.setVerificationLevel).not.toHaveBeenCalled();
  });

  it('coupe les invitations', async () => {
    const guild = makeGuild(GuildVerificationLevel.Low);
    await lockdownGuild(guild, 'raid');
    expect(guild.disableInvites).toHaveBeenCalledWith(true);
  });

  it('ne recoupe pas des invitations déjà coupées', async () => {
    const guild = makeGuild(GuildVerificationLevel.High, ['INVITES_DISABLED']);
    await lockdownGuild(guild, 'raid');
    expect(guild.disableInvites).not.toHaveBeenCalled();
  });
});

describe('unlockGuild', () => {
  it('restaure le niveau configuré et rouvre les invitations', async () => {
    const guild = makeGuild(GuildVerificationLevel.High, ['INVITES_DISABLED']);
    await unlockGuild(guild, GuildVerificationLevel.Medium, 'fin du raid');
    expect(guild.setVerificationLevel).toHaveBeenCalledWith(GuildVerificationLevel.Medium, 'fin du raid');
    expect(guild.disableInvites).toHaveBeenCalledWith(false);
  });
});

describe('kickBatch', () => {
  it('kicke chaque cible autorisée', async () => {
    const kick = vi.fn().mockResolvedValue(undefined);
    mockedFetch.mockResolvedValue({ id: 'u1', kick } as unknown as GuildMember);
    mockedAssert.mockImplementation(() => undefined);

    const out = await kickBatch({
      ctx: makeCtx(),
      guild: makeGuild(GuildVerificationLevel.Low),
      moderator: { id: 'mod' } as GuildMember,
      userIds: ['u1', 'u2'],
      reason: 'raid',
      maxBatchSize: 50,
    });

    expect(out.succeeded).toHaveLength(2);
    expect(out.skipped).toHaveLength(0);
  });

  it('saute une cible hors hiérarchie et poursuit le lot', async () => {
    mockedFetch.mockResolvedValue({ id: 'u1', kick: vi.fn() } as unknown as GuildMember);
    mockedAssert
      .mockImplementationOnce(() => { throw new ModerationError('bot_hierarchy'); })
      .mockImplementationOnce(() => undefined);

    const out = await kickBatch({
      ctx: makeCtx(),
      guild: makeGuild(GuildVerificationLevel.Low),
      moderator: { id: 'mod' } as GuildMember,
      userIds: ['u1', 'u2'],
      reason: 'raid',
      maxBatchSize: 50,
    });

    expect(out.succeeded).toEqual(['u2']);
    expect(out.skipped).toEqual([{ userId: 'u1', refusal: 'bot_hierarchy' }]);
  });

  it('tronque le lot à maxBatchSize', async () => {
    mockedFetch.mockResolvedValue({ id: 'x', kick: vi.fn() } as unknown as GuildMember);
    mockedAssert.mockImplementation(() => undefined);

    const out = await kickBatch({
      ctx: makeCtx(),
      guild: makeGuild(GuildVerificationLevel.Low),
      moderator: { id: 'mod' } as GuildMember,
      userIds: Array.from({ length: 10 }, (_, i) => `u${i}`),
      reason: 'raid',
      maxBatchSize: 3,
    });

    expect(out.succeeded).toHaveLength(3);
  });

  it('saute une cible absente du serveur', async () => {
    mockedFetch.mockResolvedValue(null);
    const out = await kickBatch({
      ctx: makeCtx(),
      guild: makeGuild(GuildVerificationLevel.Low),
      moderator: { id: 'mod' } as GuildMember,
      userIds: ['u1'],
      reason: 'raid',
      maxBatchSize: 50,
    });
    expect(out.succeeded).toHaveLength(0);
    expect(out.skipped[0]?.refusal).toBe('not_member');
  });
});

describe('banBatch', () => {
  it('bannit via guild.members.ban et compte les succès', async () => {
    mockedFetch.mockResolvedValue({ id: 'u1' } as unknown as GuildMember);
    mockedAssert.mockImplementation(() => undefined);
    const guild = makeGuild(GuildVerificationLevel.Low);

    const out = await banBatch({
      ctx: makeCtx(),
      guild,
      moderator: { id: 'mod' } as GuildMember,
      userIds: ['u1'],
      reason: 'raid',
      maxBatchSize: 50,
    });

    expect(guild.members.ban).toHaveBeenCalledWith('u1', { reason: 'raid' });
    expect(out.succeeded).toEqual(['u1']);
  });
});
