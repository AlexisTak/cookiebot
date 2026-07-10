// apps/bot/src/modules/antiraid/window.ts
import type { Redis } from 'ioredis';

/** Seul fichier du module qui parle à Redis. */

export function joinsKey(guildId: string): string {
  return `antiraid:joins:${guildId}`;
}

export function cooldownKey(guildId: string): string {
  return `antiraid:cooldown:${guildId}`;
}

/**
 * Enregistre un join et rend les IDs encore dans la fenêtre.
 *
 * Une seule pipeline : Upstash facture à la commande, et un `messageCreate`
 * bavard suffit déjà à consommer le quota (CLAUDE.md). Les joins sont rares,
 * mais la discipline reste la même.
 *
 * Le TTL vaut deux fenêtres : la clé se nettoie seule quand le serveur se calme,
 * sans cron ni balayage.
 */
export async function recordJoin(
  redis: Redis,
  guildId: string,
  userId: string,
  now: number,
  windowSeconds: number,
): Promise<string[]> {
  const key = joinsKey(guildId);
  const cutoff = now - windowSeconds * 1000;

  const results = await redis
    .multi()
    .zremrangebyscore(key, 0, cutoff)
    .zadd(key, now, userId)
    .zrange(key, 0, -1)
    .expire(key, windowSeconds * 2)
    .exec();

  // `exec()` rend `null` si la transaction est avortée (WATCH, connexion perdue).
  if (results === null) return [];

  for (const [error] of results) {
    // Jamais de catch vide : une commande en échec doit remonter, sinon la
    // fenêtre mentirait en silence et l'anti-raid ne déclencherait jamais.
    if (error !== null) throw error;
  }

  const zrange = results[2]?.[1];
  return Array.isArray(zrange) ? (zrange as string[]) : [];
}

/**
 * Pose le verrou de cooldown. Rend `true` si l'alerte peut partir.
 *
 * `SET NX EX` est atomique : un raid de cent comptes produit une alerte, pas
 * quatre-vingt-dix. `seconds` vaut au moins 1 (garanti par le schéma de config) :
 * Redis rejette `EX 0`.
 */
export async function tryAcquireAlertCooldown(
  redis: Redis,
  guildId: string,
  seconds: number,
): Promise<boolean> {
  const result = await redis.set(cooldownKey(guildId), '1', 'EX', seconds, 'NX');
  return result === 'OK';
}
