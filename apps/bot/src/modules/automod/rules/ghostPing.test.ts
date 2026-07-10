// apps/bot/src/modules/automod/rules/ghostPing.test.ts
import type { Message, PartialMessage } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { ghostPingRule } from './ghostPing.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string, createdAgoMs: number): RuleContext {
  const now = Date.now();
  const message = { content, createdTimestamp: now - createdAgoMs } as Message | PartialMessage;
  return { message, author: {} as never, guild: {} as never, config: {} as never };
}

describe('ghostPingRule', () => {
  it('retourne null pour un message sans mention', () => {
    expect(ghostPingRule.evaluate(makeCtx('Hello world', 2_000))).toBeNull();
  });

  it('détecte un @everyone supprimé en 4s', () => {
    const out = ghostPingRule.evaluate(makeCtx('@everyone', 4_000));
    expect(out).not.toBeNull();
    expect(out?.rule).toBe('ghostPing');
  });

  it('détecte un @here supprimé en 4s', () => {
    expect(ghostPingRule.evaluate(makeCtx('@here', 4_000))).not.toBeNull();
  });

  it('ignore un @everyone supprimé en 10s (au-delà du seuil)', () => {
    expect(ghostPingRule.evaluate(makeCtx('@everyone', 10_000))).toBeNull();
  });

  it('ignore un message futur (clock skew défensif)', () => {
    const ctx: RuleContext = {
      message: { content: '@everyone', createdTimestamp: Date.now() + 5_000 } as Message,
      author: {} as never,
      guild: {} as never,
      config: {} as never,
    };
    expect(ghostPingRule.evaluate(ctx)).toBeNull();
  });
});
