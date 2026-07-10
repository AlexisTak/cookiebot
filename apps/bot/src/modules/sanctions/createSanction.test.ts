import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SANCTIONS_CHANNEL,
  parseSanctionCreated,
  type ModuleContext,
  type Sanction,
} from '@cookiebot/shared';
import { createSanction } from './createSanction.js';

const GUILD_ID = '12345678901234567';

const persisted: Sanction = {
  id: 'snc_1',
  guildId: GUILD_ID,
  userId: '22345678901234567',
  moderatorId: '32345678901234567',
  type: 'mute',
  reason: 'spam',
  durationSeconds: 3600,
  deleteMessageDays: null,
  createdAt: new Date('2026-07-10T12:00:00.000Z'),
  expiresAt: new Date('2026-07-10T13:00:00.000Z'),
};

function makeCtx(): {
  ctx: ModuleContext;
  create: ReturnType<typeof vi.fn>;
  publish: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
} {
  const create = vi.fn().mockResolvedValue(persisted);
  const publish = vi.fn().mockResolvedValue(1);
  const error = vi.fn();
  const ctx = {
    client: {},
    logger: { error },
    db: { sanction: { create } },
    redis: { publish },
    config: { get: vi.fn(), set: vi.fn() },
  } as unknown as ModuleContext;
  return { ctx, create, publish, error };
}

const input = {
  id: 'snc_1',
  guildId: GUILD_ID,
  userId: '22345678901234567',
  moderatorId: '32345678901234567',
  type: 'mute',
  reason: 'spam',
  durationSeconds: 3600,
  expiresAt: new Date('2026-07-10T13:00:00.000Z'),
} as const;

describe('createSanction', () => {
  beforeEach(() => {
    delete process.env.GUILD_SHARD_COUNT;
  });

  it('persiste puis publie la sanction sur le channel Redis', async () => {
    const { ctx, create, publish } = makeCtx();

    const result = await createSanction(ctx, input);

    expect(create).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(result).toEqual(persisted);

    const [channel, raw] = publish.mock.calls[0] as [string, string];
    expect(channel).toBe(SANCTIONS_CHANNEL);
    // Le subscriber doit pouvoir relire ce que le publisher a écrit.
    expect(parseSanctionCreated(raw)).toEqual({ shardIndex: 0, sanction: persisted });
  });

  it('publie sur le shard déterminé par la guild', async () => {
    process.env.GUILD_SHARD_COUNT = '4';
    const { ctx, publish } = makeCtx();

    await createSanction(ctx, input);

    const raw = (publish.mock.calls[0] as [string, string])[1];
    expect(parseSanctionCreated(raw).shardIndex).toBe(parseInt(GUILD_ID, 10) % 4);
  });

  it('rejette une entrée invalide avant tout accès à la base', async () => {
    const { ctx, create, publish } = makeCtx();

    await expect(createSanction(ctx, { ...input, reason: '' })).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  // Le `'x' in validated ? ... ?? null : null` de createSanction.ts n'a d'effet
  // visible que sur les variantes où le champ est absent ou optionnel.
  it('normalise à null les champs absents de chaque variante', async () => {
    const base = { id: 'snc_1', guildId: GUILD_ID, userId: '2', moderatorId: '3', reason: 'x' };
    const cases = [
      { input: { ...base, type: 'warn' } as const, durationSeconds: null, deleteMessageDays: null },
      { input: { ...base, type: 'kick' } as const, durationSeconds: null, deleteMessageDays: null },
      { input: { ...base, type: 'ban' } as const, durationSeconds: null, deleteMessageDays: null },
      {
        input: { ...base, type: 'ban', deleteMessageDays: 7 } as const,
        durationSeconds: null,
        deleteMessageDays: 7,
      },
    ];

    for (const { input: sanctionInput, durationSeconds, deleteMessageDays } of cases) {
      const { ctx, create } = makeCtx();
      await createSanction(ctx, sanctionInput);
      expect(create.mock.calls[0]?.[0]).toMatchObject({
        type: sanctionInput.type,
        durationSeconds,
        deleteMessageDays,
        expiresAt: null,
      });
    }
  });

  it("retourne la sanction et loggue l'erreur si Redis échoue", async () => {
    const { ctx, publish, error } = makeCtx();
    publish.mockRejectedValue(new Error('Redis down'));

    const result = await createSanction(ctx, input);

    expect(result).toEqual(persisted);
    expect(error).toHaveBeenCalledTimes(1);
  });
});
