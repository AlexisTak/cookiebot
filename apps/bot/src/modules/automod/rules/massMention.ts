// apps/bot/src/modules/automod/rules/massMention.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const MENTION_THRESHOLD = 5;

export const massMentionRule: Rule = {
  name: 'massMention',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const content = ctx.message.content ?? '';
    // Discord mention patterns : <@userId>, <@&roleId>, @everyone, @here
    const mentionCount = (content.match(/<@[!&]?\d+>|@everyone|@here/g) ?? []).length;
    if (mentionCount <= MENTION_THRESHOLD) return null;
    return {
      rule: 'massMention',
      severity: 'medium',
      reason: `${mentionCount} mentions détectées (seuil : > ${MENTION_THRESHOLD})`,
      deleteMessage: true,
      muteRecommended: true,
    };
  },
};
