// apps/bot/src/modules/automod/rules/ghostPing.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const GHOST_PING_WINDOW_MS = 5_000;
const MASS_MENTION_REGEX = /<@[!&]?\d{17,20}>|@everyone|@here/;

export const ghostPingRule: Rule = {
  name: 'ghostPing',
  events: ['messageDelete'],
  cost: 'low',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const message = ctx.message;
    const content = message.content ?? '';
    if (!MASS_MENTION_REGEX.test(content)) return null;

    const created = message.createdTimestamp;
    const now = Date.now();
    if (created === undefined) return null;
    const delta = now - created;
    if (delta > GHOST_PING_WINDOW_MS || delta < 0) return null;

    return {
      rule: 'ghostPing',
      severity: 'medium',
      reason: `@everyone/@here supprimé ${Math.round(delta / 1000)}s après envoi (seuil : ≤ ${GHOST_PING_WINDOW_MS / 1000}s)`,
      deleteMessage: false, // déjà supprimé
      muteRecommended: true,
    };
  },
};
