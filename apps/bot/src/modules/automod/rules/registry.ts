// apps/bot/src/modules/automod/rules/registry.ts
import { characterFloodRule } from './characterFlood.js';
import { ghostPingRule } from './ghostPing.js';
import { lineFloodRule } from './lineFlood.js';
import { massCapsRule } from './massCaps.js';
import { massMentionRule } from './massMention.js';
import { scamLinksRule } from './scamLinks.js';
import type { Rule } from './type.js';

/**
 * Liste ordonnée de toutes les rules d'automod.
 *
 * L'ordre n'a pas d'incidence sur le verdict agrégé (chaque rule est
 * indépendante et pure), mais il est conservé pour la stabilité du
 * payload publié sur Redis et des logs.
 */
export const ALL_RULES: ReadonlyArray<Rule> = [
  massMentionRule,
  massCapsRule,
  characterFloodRule,
  lineFloodRule,
  scamLinksRule,
  ghostPingRule,
];
