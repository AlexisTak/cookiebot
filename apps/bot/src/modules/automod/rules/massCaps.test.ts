// apps/bot/src/modules/automod/rules/massCaps.test.ts
import type { Message } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { massCapsRule } from './massCaps.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string): RuleContext {
  return { message: { content } as Message, author: {} as never, guild: {} as never, config: {} as never };
}

describe('massCapsRule', () => {
  it('retourne null pour un message de <= 20 chars', () => {
    expect(massCapsRule.evaluate(makeCtx('HELLO'))).toBeNull();
  });

  it('retourne null pour un message de 20 chars en minuscules', () => {
    expect(massCapsRule.evaluate(makeCtx('a'.repeat(20)))).toBeNull();
  });

  it('retourne null pour exactement 70% caps (limite)', () => {
    // 14 caps + 6 minuscules = 70% caps, ratio = 0.7
    const content = 'A'.repeat(14) + 'a'.repeat(6);
    expect(massCapsRule.evaluate(makeCtx(content))).toBeNull();
  });

  it('retourne un outcome pour > 70% caps', () => {
    const content = 'A'.repeat(16) + 'a'.repeat(5); // 21 chars, 76% caps
    const out = massCapsRule.evaluate(makeCtx(content));
    expect(out).not.toBeNull();
    expect(out?.rule).toBe('massCaps');
  });

  it('ignore les chiffres et emojis dans le ratio', () => {
    // 14 caps + 5 minuscules + 5 chiffres = 19 lettres, 73% caps
    const content = 'A'.repeat(14) + 'a'.repeat(5) + '12345';
    const out = massCapsRule.evaluate(makeCtx(content));
    expect(out).not.toBeNull();
  });

  it('retourne null si aucune lettre', () => {
    expect(massCapsRule.evaluate(makeCtx('1234567890!@#$%^&*()_+'))).toBeNull();
  });
});
