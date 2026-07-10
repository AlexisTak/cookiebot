// apps/bot/src/modules/automod/rules/massCaps.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const MIN_LENGTH = 20;
const CAPS_RATIO = 0.7;

function isLetter(c: string): boolean {
  return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
}

export const massCapsRule: Rule = {
  name: 'massCaps',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const content = ctx.message.content ?? '';
    if (content.length <= MIN_LENGTH) return null;
    let letters = 0;
    let caps = 0;
    for (const c of content) {
      if (!isLetter(c)) continue;
      letters += 1;
      if (c === c.toUpperCase()) caps += 1;
    }
    if (letters === 0) return null;
    const ratio = caps / letters;
    if (ratio <= CAPS_RATIO) return null;
    return {
      rule: 'massCaps',
      severity: 'low',
      reason: `${Math.round(ratio * 100)}% de majuscules (seuil : > ${Math.round(CAPS_RATIO * 100)}%)`,
      deleteMessage: false,
      muteRecommended: true,
    };
  },
};
