// apps/bot/src/modules/automod/engine.test.ts
import type { Message, PartialMessage, Guild, GuildMember, User, GuildMemberRoleManager } from 'discord.js';
import { Collection } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { automodConfigSchema } from './config.js';
import { RuleEngine } from './engine.js';
import type { Rule, RuleContext, RuleOutcome } from './rules/type.js';

const SNOWFLAKE_CHANNEL = '123456789012345678';
const SNOWFLAKE_ROLE = '234567890123456789';
const SNOWFLAKE_USER = '345678901234567890';
const SNOWFLAKE_MESSAGE = '456789012345678901';

function makeMessage(overrides: Partial<Message | PartialMessage> = {}): Message {
  return {
    id: SNOWFLAKE_MESSAGE,
    channelId: SNOWFLAKE_CHANNEL,
    deletable: true,
    ...overrides,
  } as Message;
}

function makeAuthor(overrides: Partial<{ bot: boolean; roleIds: string[] }> = {}): GuildMember {
  const { bot = false, roleIds = [] } = overrides;
  const cache = new Collection(roleIds.map((id) => [id, { id }]));
  const roles = { cache } as unknown as GuildMemberRoleManager;
  return {
    user: { bot, id: SNOWFLAKE_USER } as User,
    roles,
  } as GuildMember;
}

function makeGuild(): Guild {
  return { id: '999999999999999999' } as Guild;
}

function makeConfig(
  partial: Partial<ReturnType<typeof automodConfigSchema.parse>> = {}
): ReturnType<typeof automodConfigSchema.parse> {
  return automodConfigSchema.parse(partial);
}

function makeRule(name: string, outcome: RuleOutcome | null): Rule {
  return {
    name,
    events: ['messageCreate', 'messageDelete'],
    cost: 'low',
    evaluate: vi.fn().mockReturnValue(outcome),
  };
}

function makeCtx(partial: {
  message?: Message;
  author?: GuildMember;
  guild?: Guild;
  config?: ReturnType<typeof automodConfigSchema.parse>;
} = {}): RuleContext {
  return {
    message: partial.message ?? makeMessage(),
    author: partial.author ?? makeAuthor(),
    guild: partial.guild ?? makeGuild(),
    config: partial.config ?? makeConfig(),
  };
}

describe('RuleEngine — exemptions upstream', () => {
  it('retourne [] si le salon est dans disabledChannels', async () => {
    const engine = new RuleEngine([
      makeRule('massMention', { rule: 'massMention', severity: 'low', reason: 'x', deleteMessage: true, muteRecommended: true }),
    ]);
    const config = makeConfig({ disabledChannels: [SNOWFLAKE_CHANNEL] });
    const ctx = makeCtx({ config });
    expect(await engine.evaluateMessage(ctx)).toEqual([]);
  });

  it("retourne [] si l'auteur a un rôle bypass", async () => {
    const engine = new RuleEngine([
      makeRule('massMention', { rule: 'massMention', severity: 'low', reason: 'x', deleteMessage: true, muteRecommended: true }),
    ]);
    const config = makeConfig({ bypassRoleIds: [SNOWFLAKE_ROLE] });
    const ctx = makeCtx({ config, author: makeAuthor({ roleIds: [SNOWFLAKE_ROLE] }) });
    expect(await engine.evaluateMessage(ctx)).toEqual([]);
  });

  it("retourne [] si l'auteur est un bot", async () => {
    const engine = new RuleEngine([
      makeRule('massMention', { rule: 'massMention', severity: 'low', reason: 'x', deleteMessage: true, muteRecommended: true }),
    ]);
    const ctx = makeCtx({ author: makeAuthor({ bot: true }) });
    expect(await engine.evaluateMessage(ctx)).toEqual([]);
  });
});

describe('RuleEngine — evaluation', () => {
  it('appelle une rule activée et agrège son outcome', async () => {
    const outcome: RuleOutcome = { rule: 'massMention', severity: 'medium', reason: '7 mentions', deleteMessage: true, muteRecommended: true };
    const rule = makeRule('massMention', outcome);
    const engine = new RuleEngine([rule]);
    const ctx = makeCtx();
    expect(await engine.evaluateMessage(ctx)).toEqual([outcome]);
    expect(rule.evaluate).toHaveBeenCalledTimes(1);
  });

  it('ignore une rule désactivée dans la config', async () => {
    const rule = makeRule('massMention', { rule: 'massMention', severity: 'low', reason: 'x', deleteMessage: true, muteRecommended: true });
    const engine = new RuleEngine([rule]);
    const config = makeConfig({
      rules: { massMention: false, massCaps: true, characterFlood: true, lineFlood: true, scamLinks: true, ghostPing: true },
    });
    const ctx = makeCtx({ config });
    expect(await engine.evaluateMessage(ctx)).toEqual([]);
    expect(rule.evaluate).not.toHaveBeenCalled();
  });

  it("ignore les rules qui n'écoutent pas l'event", async () => {
    const rule: Rule = {
      name: 'ghostPing',
      events: ['messageDelete'],
      cost: 'low',
      evaluate: vi.fn().mockReturnValue(null),
    };
    const engine = new RuleEngine([rule]);
    const ctx = makeCtx();
    expect(await engine.evaluateMessage(ctx)).toEqual([]);
    expect(rule.evaluate).not.toHaveBeenCalled();
  });

  it('filtre les outcomes null', async () => {
    const rule = makeRule('massMention', null);
    const engine = new RuleEngine([rule]);
    const ctx = makeCtx();
    expect(await engine.evaluateMessage(ctx)).toEqual([]);
  });
});

describe('RuleEngine — evaluateDelete', () => {
  it('appelle uniquement les rules qui écoutent messageDelete', () => {
    // createRule n'écoute que messageCreate : pas appelée par evaluateDelete.
    const createRule: Rule = {
      name: 'massMention',
      events: ['messageCreate'],
      cost: 'low',
      evaluate: vi.fn().mockReturnValue(null),
    };
    const deleteRule = makeRule('ghostPing', { rule: 'ghostPing', severity: 'medium', reason: 'x', deleteMessage: false, muteRecommended: true });
    const engine = new RuleEngine([createRule, deleteRule]);
    const ctx = makeCtx();
    const outcomes = engine.evaluateDelete(ctx);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.rule).toBe('ghostPing');
    expect(createRule.evaluate).not.toHaveBeenCalled();
    expect(deleteRule.evaluate).toHaveBeenCalled();
  });
});
