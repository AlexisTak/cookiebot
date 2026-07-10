// apps/bot/src/modules/automod/rules/type.ts
import type { Guild, GuildMember, Message, PartialMessage } from 'discord.js';
import type { AutomodConfig } from '../config.js';

/** Évènements Discord écoutés par une règle. */
export type RuleEvent = 'messageCreate' | 'messageUpdate' | 'messageDelete';

export type RuleSeverity = 'low' | 'medium' | 'high';

/** Verdict rendu par une règle. `null` = "ne s'applique pas à ce message". */
export type RuleOutcome = {
  rule: string;
  severity: RuleSeverity;
  reason: string;
  deleteMessage: boolean;
  muteRecommended: boolean;
};

/** Contexte passé à chaque règle. Stateless : pas d'état partagé entre rules. */
export type RuleContext = {
  message: Message | PartialMessage;
  author: GuildMember;
  guild: Guild;
  config: AutomodConfig;
};

/** Interface qu'implémente chaque règle. Pure : aucun I/O, aucun effet de bord. */
export interface Rule {
  readonly name: string;
  readonly events: ReadonlyArray<RuleEvent>;
  /** Coût de la règle : 'low' = trivial, 'high' = regex complexe. */
  readonly cost: 'low' | 'high';
  evaluate(ctx: RuleContext): RuleOutcome | null;
}
