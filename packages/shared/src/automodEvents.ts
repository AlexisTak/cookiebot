import { z } from 'zod';

/**
 * Contrat de l'event « une règle d'automod s'est déclenchée ».
 *
 * Il vit dans `shared` et non dans l'un des deux modules : le producteur
 * (automod) et le consommateur (mod-logs) ne doivent pas s'importer l'un
 * l'autre. Tous deux dépendent de ce fichier, de rien d'autre.
 */
export const AUTOMOD_FIRED_CHANNEL = 'cookiebot:automod:fired';

export interface AutomodOutcomeWire {
  rule: string;
  severity: string;
  reason: string;
}

export interface AutomodFiredPayload {
  shardIndex: number;
  guildId: string;
  userId: string;
  channelId: string | null;
  messageId: string;
  outcomes: AutomodOutcomeWire[];
  timestamp: number;
}

/**
 * Un message vient de Redis : c'est une frontière d'entrée, elle se valide.
 * Un `JSON.parse(raw) as AutomodFiredPayload` serait un mensonge statique.
 */
const automodFiredWireSchema = z.object({
  shardIndex: z.number().int().nonnegative(),
  guildId: z.string().min(1),
  userId: z.string().min(1),
  channelId: z.string().min(1).nullable(),
  messageId: z.string().min(1),
  outcomes: z
    .array(
      z.object({
        rule: z.string().min(1),
        severity: z.string().min(1),
        reason: z.string().min(1),
      }),
    )
    .min(1),
  timestamp: z.number().int().nonnegative(),
});

export function serializeAutomodFired(payload: AutomodFiredPayload): string {
  return JSON.stringify(payload);
}

export function parseAutomodFired(raw: string): AutomodFiredPayload {
  const result = automodFiredWireSchema.safeParse(JSON.parse(raw));
  if (!result.success) {
    throw new Error(
      `Payload automod malformé : ${result.error.issues[0]?.message ?? 'forme inattendue'}`,
      { cause: result.error },
    );
  }
  return result.data;
}
