// apps/bot/src/modules/automod/actions/apply.test.ts
import type { Guild, GuildMember, Message, PartialMessage, User } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { automodConfigSchema } from '../config.js';
import type { RuleOutcome } from '../rules/type.js';
import { type ApplyContext, applyActions } from './apply.js';

function makeMessage(overrides: Partial<Message | PartialMessage> = {}): Message {
  return {
    id: 'm-1',
    channelId: 'c-1',
    deletable: true,
    delete: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as Message;
}

function makeAuthor(bot = false): GuildMember {
  return {
    user: { bot, id: 'u-1' } as unknown as User,
    id: 'u-1',
    // `author.send` est la méthode du GuildMember (DM) dans discord.js.
    send: vi.fn().mockResolvedValue(undefined),
  } as unknown as GuildMember;
}

function makeGuild(): Guild {
  return { id: '123456789012345678', name: 'Test Guild' } as Guild;
}

function makeCtx(
  overrides: Partial<{
    message: Message | PartialMessage;
    author: GuildMember;
    outcomes: RuleOutcome[];
    publish: ReturnType<typeof vi.fn>;
    configGet: ReturnType<typeof vi.fn>;
  }> = {},
): ApplyContext {
  const config = automodConfigSchema.parse({});
  return {
    ctx: {
      config: { get: overrides.configGet ?? vi.fn().mockResolvedValue(config) },
      redis: { publish: overrides.publish ?? vi.fn().mockResolvedValue(1) },
      logger: { warn: vi.fn(), debug: vi.fn(), info: vi.fn(), error: vi.fn() },
      client: { user: { id: 'bot-1' }, guilds: { fetch: vi.fn() } },
      db: {} as never,
    } as never,
    message: overrides.message ?? makeMessage(),
    author: overrides.author ?? makeAuthor(),
    guild: makeGuild(),
    outcomes: overrides.outcomes ?? [],
  };
}

const sampleOutcome: RuleOutcome = {
  rule: 'massMention',
  severity: 'medium',
  reason: '7 mentions',
  deleteMessage: true,
  muteRecommended: true,
};

describe('applyActions', () => {
  it('retourne immédiatement si outcomes vide', async () => {
    const ctx = makeCtx();
    await applyActions(ctx);
    expect(ctx.ctx.redis.publish).not.toHaveBeenCalled();
  });

  it('publie sur Redis avec un payload structuré', async () => {
    const publish = vi.fn().mockResolvedValue(1);
    const ctx = makeCtx({ outcomes: [sampleOutcome], publish });
    await applyActions(ctx);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(
      'cookiebot:automod:fired',
      expect.stringContaining('massMention'),
    );
  });

  it('publie un payload qui porte un shardIndex', async () => {
    const publish = vi.fn().mockResolvedValue(1);
    const ctx = makeCtx({ outcomes: [sampleOutcome], publish });
    await applyActions(ctx);
    const [, raw] = publish.mock.calls[0] as [string, string];
    expect(JSON.parse(raw)).toMatchObject({ shardIndex: expect.any(Number) });
  });

  it('delete le message si une outcome le recommande', async () => {
    const message = makeMessage();
    const ctx = makeCtx({ message, outcomes: [sampleOutcome] });
    await applyActions(ctx);
    expect(message.delete).toHaveBeenCalledTimes(1);
  });

  it('ne delete pas si aucune outcome ne le recommande', async () => {
    const message = makeMessage();
    const ctx = makeCtx({ message, outcomes: [{ ...sampleOutcome, deleteMessage: false }] });
    await applyActions(ctx);
    expect(message.delete).not.toHaveBeenCalled();
  });

  it('skip le delete si message.deletable est false', async () => {
    const message = makeMessage({ deletable: false } as unknown as Message);
    const ctx = makeCtx({ message, outcomes: [sampleOutcome] });
    await applyActions(ctx);
    expect(message.delete).not.toHaveBeenCalled();
  });

  it('skip le mute si mute.enabled est false', async () => {
    const config = automodConfigSchema.parse({ mute: { enabled: false } });
    const ctx = makeCtx({
      outcomes: [sampleOutcome],
      configGet: vi.fn().mockResolvedValue(config),
    });
    await applyActions(ctx);
    // Pas d'erreur, le code path du mute n'est pas exécuté.
    expect(ctx.ctx.logger.warn).not.toHaveBeenCalled();
  });

  it("skip le DM si l'auteur est un bot", async () => {
    const author = makeAuthor(true);
    const ctx = makeCtx({ author, outcomes: [sampleOutcome] });
    await applyActions(ctx);
    expect(author.send).not.toHaveBeenCalled();
  });

  it("envoie un DM à l'auteur humain", async () => {
    const author = makeAuthor(false);
    const ctx = makeCtx({ author, outcomes: [sampleOutcome] });
    await applyActions(ctx);
    expect(author.send).toHaveBeenCalledTimes(1);
  });

  it('skip le mute si parseDuration throw (config invalide)', async () => {
    // Bypass zod schema to simulate a malformed duration that reaches runtime.
    const config = {
      ...automodConfigSchema.parse({}),
      mute: { enabled: true, duration: 'not-a-duration' },
    };
    const ctx = makeCtx({
      outcomes: [sampleOutcome],
      configGet: vi.fn().mockResolvedValue(config),
    });
    await expect(applyActions(ctx)).resolves.not.toThrow();
    expect(ctx.ctx.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ guildId: '123456789012345678' }),
      expect.stringContaining('mute.duration invalide'),
    );
  });
});
