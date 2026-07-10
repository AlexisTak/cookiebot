import { z } from 'zod';
import type { Sanction } from './db.js';
import { sanctionTypeSchema } from './sanction.js';

/**
 * Contrat de l'event inter-modules « une sanction vient d'être créée ».
 *
 * Il vit dans `shared` et non dans l'un des deux modules : le producteur
 * (sanctions) et le consommateur (mod-logs) ne doivent pas s'importer
 * l'un l'autre. Tous deux dépendent de ce fichier, de rien d'autre.
 */
export const SANCTIONS_CHANNEL = 'cookiebot:sanctions:created';

/**
 * Le payload tel qu'il existe en mémoire, des deux côtés du fil.
 */
export interface SanctionCreatedPayload {
  shardIndex: number;
  sanction: Sanction;
}

/**
 * Le payload tel qu'il existe SUR le fil, validé à l'exécution.
 *
 * `JSON.stringify` sérialise une `Date` en string ISO 8601 et `JSON.parse`
 * la laisse string. Un `JSON.parse(raw) as SanctionCreatedPayload` est donc
 * un mensonge : `createdAt` promet une `Date` et livre une `string`, et le
 * premier `.getTime()` lève un `TypeError` que le typecheck n'a pas vu.
 *
 * La garde doit être un schéma zod, pas une annotation de type : `as` et
 * `satisfies` sont purement statiques et ne génèrent aucun code. Rien
 * n'empêcherait un `type: "banane"` d'atteindre le `switch` de
 * `buildSanctionEmbed`, qui n'a pas de branche par défaut et retournerait
 * `undefined` — Discord rejetterait l'embed, et l'erreur remontée
 * accuserait le salon plutôt que le payload.
 *
 * Un message vient de Redis : c'est une frontière d'entrée, elle se valide.
 */
const isoDate = z.string().datetime({ offset: true });

const sanctionCreatedWireSchema = z.object({
  shardIndex: z.number().int().nonnegative(),
  sanction: z.object({
    id: z.string().min(1),
    guildId: z.string().min(1),
    userId: z.string().min(1),
    moderatorId: z.string().min(1),
    type: sanctionTypeSchema,
    reason: z.string().min(1),
    durationSeconds: z.number().int().nullable(),
    deleteMessageDays: z.number().int().nullable(),
    createdAt: isoDate,
    expiresAt: isoDate.nullable(),
  }),
});

/**
 * Calcule le shard responsable d'une guild. Stable : les snowflakes sont des entiers.
 *
 * `parseInt` sur un snowflake > 2^53 perd de la précision, mais de façon
 * *déterministe* : publisher et subscriber calculent la même valeur, donc le
 * routage reste cohérent même s'il n'est pas uniformément réparti.
 *
 * Lève si `shardCount` est invalide. Un `% 0` rendrait `NaN`, jamais égal à
 * l'index d'aucune instance : plus aucune sanction ne serait logguée, en
 * silence. Mieux vaut refuser de démarrer qu'observer un salon de logs vide
 * sans comprendre pourquoi.
 */
export function shardIndexForGuild(guildId: string, shardCount: number): number {
  if (!Number.isInteger(shardCount) || shardCount < 1) {
    throw new Error(`GUILD_SHARD_COUNT invalide : ${shardCount} (attendu : entier >= 1)`);
  }
  const id = parseInt(guildId, 10);
  if (Number.isNaN(id)) {
    throw new Error(`guildId non numérique : ${guildId}`);
  }
  return id % shardCount;
}

export function serializeSanctionCreated(payload: SanctionCreatedPayload): string {
  return JSON.stringify(payload);
}

/**
 * Parse un payload reçu sur Redis et revivifie ses dates.
 *
 * Lève si le JSON est illisible ou si la forme ne correspond pas — l'appelant
 * attrape et loggue. Mieux vaut une erreur nommée qu'un embed corrompu.
 */
export function parseSanctionCreated(raw: string): SanctionCreatedPayload {
  const result = sanctionCreatedWireSchema.safeParse(JSON.parse(raw));
  if (!result.success) {
    throw new Error(
      `Payload sanction malformé : ${result.error.issues[0]?.message ?? 'forme inattendue'}`,
      {
        cause: result.error,
      },
    );
  }

  const { createdAt, expiresAt, ...rest } = result.data.sanction;
  return {
    shardIndex: result.data.shardIndex,
    sanction: {
      ...rest,
      createdAt: new Date(createdAt),
      expiresAt: expiresAt === null ? null : new Date(expiresAt),
    },
  };
}
