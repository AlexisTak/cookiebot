import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from 'pino';
import type { EmbedBuilder } from 'discord.js';
import type { ModuleContext, ModLogsConfig, Sanction } from '@cookiebot/shared';
import { handleSanctionCreated } from './listener.js';

function silentLogger(): Logger {
  return {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
    trace: () => {},
    fatal: () => {},
    child: () => silentLogger(),
    level: 'silent',
  } as unknown as Logger;
}

const baseSanction: Sanction = {
  id: 's1',
  guildId: '12345678901234567',
  userId: '12345678901234568',
  moderatorId: '12345678901234569',
  type: 'warn',
  reason: 'spam',
  durationSeconds: null,
  deleteMessageDays: null,
  createdAt: new Date('2026-07-10T12:00:00Z'),
  expiresAt: null,
};

interface Harness {
  sendMessage: ReturnType<typeof vi.fn>;
  configGet: ReturnType<typeof vi.fn>;
  ctx: ModuleContext<ModLogsConfig>;
}

function makeHarness(opts: {
  configValue: ModLogsConfig;
  isEnabled: boolean;
}): Harness {
  const sendMessage = vi.fn().mockResolvedValue(undefined);
  const configGet = vi.fn().mockResolvedValue(opts.configValue);

  const ctx = {
    logger: silentLogger(),
    db: {} as never,
    redis: {} as never,
    config: { get: configGet, set: vi.fn() },
    client: {
      channels: {
        fetch: vi.fn().mockImplementation(async (id: string) => ({
          id,
          isTextBased: () => true,
          send: sendMessage,
        })),
      },
    },
  } as unknown as ModuleContext<ModLogsConfig>;

  return { sendMessage, configGet, ctx };
}

describe('handleSanctionCreated (gating)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('poste un embed si module activé + logChannelId set + bon shard', async () => {
    const { ctx, sendMessage } = makeHarness({
      configValue: { logChannelId: '12345678901234570' },
      isEnabled: true,
    });
    await handleSanctionCreated({
      ctx,
      payload: { shardIndex: 0, sanction: baseSanction },
      myShardIndex: 0,
      isEnabled: async () => true,
    });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const embed = sendMessage.mock.calls[0]?.[0] as { embeds: EmbedBuilder[] };
    expect(embed.embeds).toHaveLength(1);
  });

  it('ne poste pas si logChannelId est null', async () => {
    const { ctx, sendMessage } = makeHarness({
      configValue: { logChannelId: null },
      isEnabled: true,
    });
    await handleSanctionCreated({
      ctx,
      payload: { shardIndex: 0, sanction: baseSanction },
      myShardIndex: 0,
      isEnabled: async () => true,
    });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('ne poste pas si isEnabled false (toggle off)', async () => {
    const { ctx, sendMessage } = makeHarness({
      configValue: { logChannelId: '12345678901234570' },
      isEnabled: false,
    });
    await handleSanctionCreated({
      ctx,
      payload: { shardIndex: 0, sanction: baseSanction },
      myShardIndex: 0,
      isEnabled: async () => false,
    });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("logge et n'avale pas quand l'envoi échoue (Unknown Channel)", async () => {
    const errorLogger = {
      info: () => {},
      warn: () => {},
      error: vi.fn(),
      debug: () => {},
      trace: () => {},
      fatal: () => {},
      child: () => errorLogger,
      level: 'silent',
    } as unknown as Logger;

    const sendMessage = vi.fn().mockRejectedValue(new Error('Unknown Channel'));
    const ctx = {
      logger: errorLogger,
      db: {} as never,
      redis: {} as never,
      config: {
        get: vi.fn().mockResolvedValue({ logChannelId: '12345678901234570' }),
        set: vi.fn(),
      },
      client: {
        channels: {
          fetch: vi.fn().mockResolvedValue({
            id: '12345678901234570',
            isTextBased: () => true,
            send: sendMessage,
          }),
        },
      },
    } as unknown as ModuleContext<ModLogsConfig>;

    await expect(
      handleSanctionCreated({
        ctx,
        payload: { shardIndex: 0, sanction: baseSanction },
        myShardIndex: 0,
        isEnabled: async () => true,
      }),
    ).resolves.toBeUndefined();
    expect(errorLogger.error).toHaveBeenCalled();
  });
});
