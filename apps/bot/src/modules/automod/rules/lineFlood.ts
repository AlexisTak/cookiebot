// apps/bot/src/modules/automod/rules/lineFlood.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const LINE_THRESHOLD = 3;
const SIMILARITY_THRESHOLD = 0.8;

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const maxLen = Math.max(a.length, b.length);
  let same = 0;
  const minLen = Math.min(a.length, b.length);
  for (let i = 0; i < minLen; i += 1) {
    if (a[i] === b[i]) same += 1;
  }
  return same / maxLen;
}

export const lineFloodRule: Rule = {
  name: 'lineFlood',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const content = ctx.message.content ?? '';
    const lines = content.split('\n').filter((l) => l.trim().length > 0);
    if (lines.length < LINE_THRESHOLD) return null;
    let maxRun = 1;
    let currentRun = 1;
    for (let i = 1; i < lines.length; i += 1) {
      const prev = lines[i - 1];
      const cur = lines[i];
      if (prev !== undefined && cur !== undefined && similarity(prev, cur) > SIMILARITY_THRESHOLD) {
        currentRun += 1;
        if (currentRun > maxRun) maxRun = currentRun;
      } else {
        currentRun = 1;
      }
    }
    if (maxRun < LINE_THRESHOLD) return null;
    return {
      rule: 'lineFlood',
      severity: 'low',
      reason: `${maxRun} lignes quasi-identiques (seuil : ≥ ${LINE_THRESHOLD})`,
      deleteMessage: true,
      muteRecommended: true,
    };
  },
};
