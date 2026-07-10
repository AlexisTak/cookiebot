import { z } from 'zod';

/**
 * Contrat des events inter-modules « anti-raid ».
 *
 * Il vit dans `shared` et non dans l'un des modules : le producteur
 * (antiraid) et le consommateur (mod-logs) ne doivent pas s'importer
 * l'un l'autre. Tous deux dépendent de ce fichier, de rien d'autre.
 */

/** Une détection de raid. Trace seule : l'alerte interactive appartient au module antiraid. */
export const ANTIRAID_DETECTED_CHANNEL = 'cookiebot:antiraid:detected';
/** Une alerte a été traitée par un modérateur. */
export const ANTIRAID_RESOLVED_CHANNEL = 'cookiebot:antiraid:resolved';

export const antiraidActionSchema = z.enum(['lockdown', 'unlock', 'kick', 'ban', 'ignored']);
export type AntiraidAction = z.infer<typeof antiraidActionSchema>;

export interface AntiraidDetectedPayload {
  shardIndex: number;
  guildId: string;
  alertId: string;
  joinCount: number;
  youngCount: number;
  windowSeconds: number;
  detectedAt: number;
}

export interface AntiraidResolvedPayload {
  shardIndex: number;
  guildId: string;
  alertId: string;
  action: AntiraidAction;
  moderatorId: string;
  /** Cibles effectivement sanctionnées (kick/ban), sinon 0. */
  affected: number;
  /** Cibles sautées faute de permission ou de hiérarchie. */
  skipped: number;
  resolvedAt: number;
}

/**
 * Un message vient de Redis : c'est une frontière d'entrée, elle se valide.
 * Un `JSON.parse(raw) as AntiraidDetectedPayload` serait un mensonge statique :
 * `action: 'banane'` passerait le typecheck et la fonction avalant le payload
 * (typée `AntiraidAction`) exploserait à l'exécution sans qu'on sache pourquoi.
 */
const detectedWireSchema = z.object({
  shardIndex: z.number().int().nonnegative(),
  guildId: z.string().min(1),
  alertId: z.string().min(1),
  joinCount: z.number().int().nonnegative(),
  youngCount: z.number().int().nonnegative(),
  windowSeconds: z.number().int().positive(),
  detectedAt: z.number().int().nonnegative(),
});

const resolvedWireSchema = z.object({
  shardIndex: z.number().int().nonnegative(),
  guildId: z.string().min(1),
  alertId: z.string().min(1),
  action: antiraidActionSchema,
  moderatorId: z.string().min(1),
  affected: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  resolvedAt: z.number().int().nonnegative(),
});

export function serializeAntiraidDetected(p: AntiraidDetectedPayload): string {
  return JSON.stringify(p);
}

export function parseAntiraidDetected(raw: string): AntiraidDetectedPayload {
  const result = detectedWireSchema.safeParse(JSON.parse(raw));
  if (!result.success) {
    throw new Error(
      `Payload antiraid:detected malformé : ${result.error.issues[0]?.message ?? 'forme inattendue'}`,
      { cause: result.error },
    );
  }
  return result.data;
}

export function serializeAntiraidResolved(p: AntiraidResolvedPayload): string {
  return JSON.stringify(p);
}

export function parseAntiraidResolved(raw: string): AntiraidResolvedPayload {
  const result = resolvedWireSchema.safeParse(JSON.parse(raw));
  if (!result.success) {
    throw new Error(
      `Payload antiraid:resolved malformé : ${result.error.issues[0]?.message ?? 'forme inattendue'}`,
      { cause: result.error },
    );
  }
  return result.data;
}
