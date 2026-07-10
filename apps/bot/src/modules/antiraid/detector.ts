// apps/bot/src/modules/antiraid/detector.ts
import type { AntiraidConfig } from './config.js';
import { accountAgeMs } from './snowflake.js';

/**
 * `userIds` : tout ce qui a rejoint dans la fenêtre.
 * `youngUserIds` : le sous-ensemble des comptes récents.
 *
 * Les actions (kick, ban) ne visent QUE `youngUserIds`. Pendant un raid, des
 * membres légitimes rejoignent aussi ; les sanctionner parce qu'ils sont
 * arrivés au mauvais moment serait le dégât que ce module doit éviter.
 */
export interface RaidVerdict {
  userIds: string[];
  youngUserIds: string[];
  detectedAt: number;
}

/**
 * Pur : aucun I/O, aucun accès Discord. Les deux signaux sont exigés.
 *
 * Une vidéo virale produit un pic de joins de comptes ANCIENS : le seuil de
 * joins est atteint, le ratio d'âge ne l'est pas, rien ne se déclenche. C'est
 * ce qui distingue l'anti-raid d'un simple compteur de joins.
 */
export function evaluate(
  userIds: readonly string[],
  config: AntiraidConfig,
  now: number,
): RaidVerdict | null {
  if (userIds.length < config.joinThreshold) return null;

  const youngThresholdMs = config.youngAccountHours * 3_600_000;
  const youngUserIds = userIds.filter((id) => accountAgeMs(id, now) < youngThresholdMs);

  if (youngUserIds.length / userIds.length < config.youngAccountRatio) return null;

  return { userIds: [...userIds], youngUserIds, detectedAt: now };
}
