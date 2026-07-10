// apps/bot/src/modules/antiraid/snowflake.ts

/**
 * Un ID Discord est un snowflake : ses 42 bits de poids fort encodent le
 * nombre de millisecondes écoulées depuis l'epoch Discord.
 *
 * La date de création d'un compte se lit donc dans son ID. La fenêtre de joins
 * n'a besoin de stocker que des IDs : aucun appel API, aucun âge à persister.
 */
const DISCORD_EPOCH = 1_420_070_400_000n;

export function accountCreatedAt(userId: string): Date {
  return new Date(Number((BigInt(userId) >> 22n) + DISCORD_EPOCH));
}

export function accountAgeMs(userId: string, now: number): number {
  return now - accountCreatedAt(userId).getTime();
}
