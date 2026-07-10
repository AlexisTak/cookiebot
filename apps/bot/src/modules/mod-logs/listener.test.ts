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

function makeHarness(opts: { configValue: ModLogsConfig }): Harness {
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

  it('poste un embed si logChannelId set + bon shard', async () => {
    const { ctx, sendMessage } = makeHarness({
      configValue: { logChannelId: '12345678901234570' },
    });
    await handleSanctionCreated({
      ctx,
      payload: { shardIndex: 0, sanction: baseSanction },
      myShardIndex: 0,
    });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const embed = sendMessage.mock.calls[0]?.[0] as { embeds: EmbedBuilder[] };
    expect(embed.embeds).toHaveLength(1);
  });

  // Garde contre la régression du `moderatorTag: 'mod'` codé en dur : l'embed
  // doit nommer le vrai modérateur, sans quoi le log ne répond pas à « qui a agi ».
  it("l'embed mentionne le modérateur de la sanction", async () => {
    const { ctx, sendMessage } = makeHarness({
      configValue: { logChannelId: '12345678901234570' },
    });
    await handleSanctionCreated({
      ctx,
      payload: { shardIndex: 0, sanction: baseSanction },
      myShardIndex: 0,
    });
    const { embeds } = sendMessage.mock.calls[0]?.[0] as { embeds: EmbedBuilder[] };
    expect(JSON.stringify(embeds[0]?.toJSON())).toContain(baseSanction.moderatorId);
  });

  it('ne poste pas si logChannelId est null', async () => {
    const { ctx, sendMessage } = makeHarness({ configValue: { logChannelId: null } });
    await handleSanctionCreated({
      ctx,
      payload: { shardIndex: 0, sanction: baseSanction },
      myShardIndex: 0,
    });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('ne poste pas si le payload vise un autre shard (pas de double-post)', async () => {
    const { ctx, sendMessage, configGet } = makeHarness({
      configValue: { logChannelId: '12345678901234570' },
    });
    await handleSanctionCreated({
      ctx,
      payload: { shardIndex: 1, sanction: baseSanction },
      myShardIndex: 0,
    });
    expect(sendMessage).not.toHaveBeenCalled();
    // Le court-circuit est AVANT la lecture de config : pas de commande Redis gâchée.
    expect(configGet).not.toHaveBeenCalled();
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
      }),
    ).resolves.toBeUndefined();
    expect(errorLogger.error).toHaveBeenCalled();
  });
});
