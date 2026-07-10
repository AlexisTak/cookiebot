// apps/bot/src/modules/automod/rules/characterFlood.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const FLOOD_THRESHOLD = 10;

export const characterFloodRule: Rule = {
  name: 'characterFlood',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const content = ctx.message.content ?? '';
    // Trouve la plus longue séquence d'un même caractère.
    let maxRun = 1;
    let currentRun = 1;
    for (let i = 1; i < content.length; i += 1) {
      if (content[i] === content[i - 1]) {
        currentRun += 1;
        if (currentRun > maxRun) maxRun = currentRun;
      } else {
        currentRun = 1;
      }
    }
    if (maxRun < FLOOD_THRESHOLD) return null;
    return {
      rule: 'characterFlood',
      severity: 'low',
      reason: `${maxRun} caractères identiques consécutifs (seuil : ≥ ${FLOOD_THRESHOLD})`,
      deleteMessage: true,
      muteRecommended: true,
    };
  },
};
