// apps/bot/src/modules/automod/rules/scamLinks.test.ts
import type { Message } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { scamLinksRule } from './scamLinks.js';
import { automodConfigSchema } from '../config.js';
import type { RuleContext } from './type.js';

function makeCtx(content: string, scamLinkPatterns: string[] = []): RuleContext {
  return {
    message: { content } as Message,
    author: {} as never,
    guild: {} as never,
    config: automodConfigSchema.parse({ scamLinkPatterns }),
  };
}

describe('scamLinksRule', () => {
  it('retourne null pour un message sans lien', () => {
    expect(scamLinksRule.evaluate(makeCtx('Hello world'))).toBeNull();
  });

  it('retourne null pour un lien whitelisted (discord.com)', () => {
    expect(scamLinksRule.evaluate(makeCtx('Check https://discord.com/channels/123'))).toBeNull();
  });

  it('retourne null pour un lien whitelisted (youtube.com)', () => {
    expect(scamLinksRule.evaluate(makeCtx('Regarde https://youtube.com/watch?v=abc'))).toBeNull();
  });

  it('détecte discord.gift (nitro scam)', () => {
    const out = scamLinksRule.evaluate(makeCtx('Claim ton nitro sur https://discord.gift/free'));
    expect(out).not.toBeNull();
    expect(out?.rule).toBe('scamLinks');
    expect(out?.reason).toContain('discord.gift');
  });

  it('détecte discord-app.com (phishing)', () => {
    expect(scamLinksRule.evaluate(makeCtx('https://discord-app.com/login'))).not.toBeNull();
  });

  it('détecte un TLD douteux (.ru)', () => {
    expect(scamLinksRule.evaluate(makeCtx('Check http://malware.ru/payload'))).not.toBeNull();
  });

  it('détecte un TLD douteux (.tk)', () => {
    expect(scamLinksRule.evaluate(makeCtx('https://free-nitro.tk/claim'))).not.toBeNull();
  });

  it('détecte un pattern custom', () => {
    const out = scamLinksRule.evaluate(makeCtx('Va sur example.com', ['example\\.com']));
    expect(out).not.toBeNull();
    expect(out?.reason).toContain('example\\.com');
  });
});
