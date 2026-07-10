// apps/bot/src/modules/automod/rules/scamLinks.ts
import type { Rule, RuleContext, RuleOutcome } from './type.js';

const BUILTIN_PATTERNS: ReadonlyArray<{ name: string; regex: RegExp }> = [
  { name: 'discord.gift nitro scam', regex: /discord\.gift\/[a-zA-Z0-9]+/i },
  { name: 'discord-app phishing', regex: /discord-app\.com/i },
  { name: 'TLD douteux (.ru, .tk, .ml, .ga, .cf, .gq)', regex: /https?:\/\/[a-z0-9.-]+\.(ru|tk|ml|ga|cf|gq)(\/|$)/i },
];

const WHITELIST_DOMAINS: ReadonlySet<string> = new Set([
  'discord.com',
  'discord.gg',
  'discordapp.com',
  'youtube.com',
  'youtu.be',
  'github.com',
  'twitter.com',
  'x.com',
  'twitch.tv',
]);

function extractDomains(content: string): string[] {
  const urlRegex = /https?:\/\/[^\s>]+/gi;
  const matches = content.match(urlRegex) ?? [];
  return matches.map((u) => {
    try {
      const url = new URL(u);
      return url.hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return '';
    }
  }).filter((d) => d.length > 0);
}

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
        // Pattern invalide : on l'ignore silencieusement.
      }
    }

    // Filtre les domaines whitelistés.
    const domains = extractDomains(content);
    const suspicious = domains.filter((d) => !WHITELIST_DOMAINS.has(d));
    if (suspicious.length === 0) return null;

    // Domaine(s) non whitelisté(s) mais aucun pattern déclenché : on ne signale pas
    // automatiquement (les patterns builtin ci-dessus auraient matché un scam connu).
    return null;
  },
};
