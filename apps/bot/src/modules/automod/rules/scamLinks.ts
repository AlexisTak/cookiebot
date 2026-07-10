// apps/bot/src/modules/automod/rules/scamLinks.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const BUILTIN_PATTERNS: ReadonlyArray<{ name: string; regex: RegExp }> = [
  { name: 'discord.gift nitro scam', regex: /discord\.gift\/[a-zA-Z0-9]+/i },
  { name: 'discord-app phishing', regex: /discord-app\.com/i },
  { name: 'TLD douteux (.ru, .tk, .ml, .ga, .cf, .gq)', regex: /https?:\/\/[a-z0-9.-]+\.(ru|tk|ml|ga|cf|gq)(\/|$)/i },
];

export const scamLinksRule: Rule = {
  name: 'scamLinks',
  events: ['messageCreate', 'messageUpdate'],
  cost: 'high',
  evaluate(ctx: RuleContext): RuleOutcome | null {
    const content = ctx.message.content ?? '';

    // Teste chaque pattern builtin (sur le contenu brut, pas seulement les URLs).
    for (const { name, regex } of BUILTIN_PATTERNS) {
      if (regex.test(content)) {
        return {
          rule: 'scamLinks',
          severity: 'high',
          reason: `Pattern de scam détecté : ${name}`,
          deleteMessage: true,
          muteRecommended: true,
        };
      }
    }

    // Teste la liste noire custom. Ce sont des sous-chaînes littérales, jamais
    // des regex : `includes` est linéaire, donc pas de ReDoS possible sur le
    // chemin chaud. Les entrées sont déjà trim + lowercase (cf. `config.ts`).
    const haystack = content.toLowerCase();
    const hit = ctx.config.scamLinkBlocklist.find((entry) => haystack.includes(entry));
    if (hit !== undefined) {
      return {
        rule: 'scamLinks',
        severity: 'high',
        reason: `Entrée de la liste noire détectée : ${hit}`,
        deleteMessage: true,
        muteRecommended: true,
      };
    }

    // Aucune correspondance sur les patterns builtin ni sur la liste noire : on
    // ne signale pas. Les builtin couvrent les scams connus ; un domaine inconnu
    // non matché n'est pas une preuve de scam.
    return null;
  },
};
