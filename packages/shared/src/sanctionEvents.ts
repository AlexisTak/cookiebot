import type { Sanction, SanctionType } from './db.js';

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
 * Le payload tel qu'il existe SUR le fil.
 *
 * `JSON.stringify` sérialise une `Date` en string ISO 8601 et `JSON.parse`
 * la laisse string. Un `JSON.parse(raw) as SanctionCreatedPayload` est donc
 * un mensonge : `createdAt` promet une `Date` et livre une `string`, et le
 * premier `.getTime()` lève un `TypeError` que le typecheck n'a pas vu.
 *
 * Ce type nomme la forme réelle du fil pour que `parseSanctionCreated`
 * puisse revivifier les dates sous le contrôle du compilateur.
 */
interface SanctionCreatedWire {
  shardIndex: number;
  sanction: Omit<Sanction, 'createdAt' | 'expiresAt'> & {
    createdAt: string;
    expiresAt: string | null;
  };
}

/** Calcule le shard responsable d'une guild. Stable : les snowflakes sont des entiers. */
export function shardIndexForGuild(guildId: string, shardCount: number): number {
  return parseInt(guildId, 10) % shardCount;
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
  const wire = JSON.parse(raw) as SanctionCreatedWire;

  if (typeof wire.shardIndex !== 'number' || typeof wire.sanction !== 'object') {
    throw new Error('Payload sanction malformé : shardIndex ou sanction manquant');
  }

  const { createdAt, expiresAt, ...rest } = wire.sanction;
  const createdAtDate = new Date(createdAt);
  if (Number.isNaN(createdAtDate.getTime())) {
    throw new Error(`Payload sanction malformé : createdAt illisible (${createdAt})`);
  }

  let expiresAtDate: Date | null = null;
  if (expiresAt !== null) {
    expiresAtDate = new Date(expiresAt);
    if (Number.isNaN(expiresAtDate.getTime())) {
      throw new Error(`Payload sanction malformé : expiresAt illisible (${expiresAt})`);
    }
  }

  return {
    shardIndex: wire.shardIndex,
    sanction: {
      ...rest,
      type: rest.type satisfies SanctionType,
      createdAt: createdAtDate,
      expiresAt: expiresAtDate,
    },
  };
}
