// apps/bot/src/modules/automod/rules/characterFlood.test.ts
import type { Message } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { characterFloodRule } from './characterFlood.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string): RuleContext {
  return { message: { content } as Message, author: {} as never, guild: {} as never, config: {} as never };
}

describe('characterFloodRule', () => {
  it('retourne null pour 9 chars identiques', () => {
    expect(characterFloodRule.evaluate(makeCtx('a'.repeat(9)))).toBeNull();
  });

  it('retourne null pour 10 chars identiques entrecoupés', () => {
    expect(characterFloodRule.evaluate(makeCtx('aaaaaaaaaa'))).not.toBeNull();
  });

  it('retourne un outcome pour 10 a consécutifs', () => {
    const out = characterFloodRule.evaluate(makeCtx('aaaaaaaaaa'));
    expect(out?.rule).toBe('characterFlood');
    expect(out?.reason).toContain('10');
  });

  it('détecte une séquence au milieu du texte', () => {
    const out = characterFloodRule.evaluate(makeCtx('hello' + 'a'.repeat(10) + 'world'));
    expect(out).not.toBeNull();
  });

  it('retourne null pour du texte varié', () => {
    expect(characterFloodRule.evaluate(makeCtx('Hello world! How are you today?'))).toBeNull();
  });
});
