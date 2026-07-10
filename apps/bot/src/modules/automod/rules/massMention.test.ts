// apps/bot/src/modules/automod/rules/massMention.test.ts
import type { Message } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { massMentionRule } from './massMention.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string): RuleContext {
  return {
    message: { content } as Message,
    author: {} as never,
    guild: {} as never,
    config: {} as never,
  };
}

describe('massMentionRule', () => {
  it('retourne null pour 0 mention', () => {
    expect(massMentionRule.evaluate(makeCtx('Hello world'))).toBeNull();
  });

  it('retourne null pour exactement 5 mentions', () => {
    const content = '<@1> <@2> <@3> <@4> <@5>';
    expect(massMentionRule.evaluate(makeCtx(content))).toBeNull();
  });

  it('retourne un outcome pour 6 mentions user', () => {
    const content = '<@1> <@2> <@3> <@4> <@5> <@6>';
    const out = massMentionRule.evaluate(makeCtx(content));
    expect(out).not.toBeNull();
    expect(out?.rule).toBe('massMention');
    expect(out?.reason).toContain('6');
  });

  it('compte @everyone comme mention', () => {
    expect(massMentionRule.evaluate(makeCtx('@everyone'))).toBeNull();
    expect(massMentionRule.evaluate(makeCtx('@everyone @everyone @everyone @everyone @everyone @everyone'))).not.toBeNull();
  });

  it('compte les rôles comme mentions', () => {
    const content = '<@&1> <@&2> <@&3> <@&4> <@&5> <@&6>';
    expect(massMentionRule.evaluate(makeCtx(content))).not.toBeNull();
  });
});
