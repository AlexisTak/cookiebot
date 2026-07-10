// apps/bot/src/modules/automod/engine.ts
import type { AutomodConfig } from './config.js';
import type { Rule, RuleContext, RuleEvent, RuleOutcome } from './rules/type.js';

/**
 * Dispatcher des règles d'automod.
 *
 * Pour chaque event Discord pertinent, appelle les rules activées dans la config
 * et agrège leurs outcomes. Les exemptions (bot, rôle bypass, salon opt-out) sont
 * résolues une seule fois en amont, ici, pour que chaque rule n'ait pas à les
 * réimplémenter. La classe reste sans I/O : aucune écriture Discord, aucun log.
 */
export class RuleEngine {
  constructor(private readonly rules: ReadonlyArray<Rule>) {}

  /** Pour les events `messageCreate` et `messageUpdate`. */
  async evaluateMessage(ctx: RuleContext): Promise<RuleOutcome[]> {
    if (this.isExempt(ctx)) return [];
    return this.runRules(ctx, 'messageCreate');
  }

  /** Pour l'event `messageDelete`. Synchrone : pas d'attente Discord requise. */
  evaluateDelete(ctx: RuleContext): RuleOutcome[] {
    if (this.isExempt(ctx)) return [];
    return this.runRules(ctx, 'messageDelete');
  }

  /** Vrai si l'auteur ou le salon doit être ignoré par l'automod. */
  private isExempt(ctx: RuleContext): boolean {
    const { config, author, message } = ctx;
    if (config.disabledChannels.includes(message.channelId ?? '')) return true;
    if (author.user.bot) return true;
    const memberRoleIds = author.roles.cache.map((r) => r.id);
    if (memberRoleIds.some((id) => config.bypassRoleIds.includes(id))) return true;
    return false;
  }

  private runRules(ctx: RuleContext, event: RuleEvent): RuleOutcome[] {
    const outcomes: RuleOutcome[] = [];
    for (const rule of this.rules) {
      // rule.name est garanti être une RuleName (clé valide de config.rules).
      // L'accès typé via Record<string, ...> reste sûr : on filtre sur un bool.
      if (!(ctx.config.rules as Record<string, boolean | undefined>)[rule.name]) continue;
      if (!rule.events.includes(event)) continue;
      const out = rule.evaluate(ctx);
      if (out !== null) outcomes.push(out);
    }
    return outcomes;
  }
}
