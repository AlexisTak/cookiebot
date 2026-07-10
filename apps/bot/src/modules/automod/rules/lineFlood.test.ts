// apps/bot/src/modules/automod/rules/lineFlood.test.ts
import type { Message } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { lineFloodRule } from './lineFlood.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string): RuleContext {
  return { message: { content } as Message, author: {} as never, guild: {} as never, config: {} as never };
}

describe('lineFloodRule', () => {
  it('retourne null pour 1 ligne', () => {
    expect(lineFloodRule.evaluate(makeCtx('hello'))).toBeNull();
  });

  it('retourne null pour 2 lignes identiques', () => {
    expect(lineFloodRule.evaluate(makeCtx('spam\nspam'))).toBeNull();
  });

  it('retourne un outcome pour 3 lignes identiques', () => {
    const out = lineFloodRule.evaluate(makeCtx('spam\nspam\nspam'));
    expect(out).not.toBeNull();
    expect(out?.rule).toBe('lineFlood');
  });

  it('retourne un outcome pour 4 lignes identiques', () => {
    expect(lineFloodRule.evaluate(makeCtx('spam\nspam\nspam\nspam'))).not.toBeNull();
  });

  it('ignore les lignes vides', () => {
    // 3 'spam' séparés par des lignes vides = 3 lignes quasi-identiques
    const out = lineFloodRule.evaluate(makeCtx('spam\n\nspam\n\nspam'));
    expect(out).not.toBeNull();
  });
});
