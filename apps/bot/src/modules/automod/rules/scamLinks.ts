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

    // Teste les patterns custom (sur le contenu brut).
    for (const pattern of ctx.config.scamLinkPatterns) {
      try {
        const customRegex = new RegExp(pattern, 'i');
        if (customRegex.test(content)) {
          return {
            rule: 'scamLinks',
            severity: 'high',
            reason: `Pattern custom déclenché : ${pattern}`,
            deleteMessage: true,
            muteRecommended: true,
          };
        }
      } catch {
        // `automodConfigSchema` refuse déjà les regex qui ne compilent pas, donc
        // ce catch ne devrait jamais se déclencher. Il reste pour les lignes
        // écrites en base avant cette validation : une regex morte doit ignorer
        // ce pattern, pas faire tomber l'automod pour tout le serveur. La règle
        // est pure (pas de `ctx.logger`), d'où l'absence de log ici.
      }
    }

    // Aucune correspondance sur les patterns builtin ni custom : on ne signale
    // pas. Les builtin couvrent les scams connus ; un domaine inconnu non matché
    // par un pattern n'est pas une preuve de scam.
    return null;
  },
};
