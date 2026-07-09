import { z } from 'zod';

/**
 * Schéma zod pour la création d'une sanction.
 *
 * Le dépôt (`SanctionRepo.create`) ne valide PAS : c'est une couche
 * fine sur SQL. La validation vit ici et est appliquée par l'appelant
 * (commande, détecteur automod, etc.). Un test peut appeler `create`
 * avec n'importe quoi ; un module applicatif doit passer par ce schéma
 * d'abord.
 *
 * `z.discriminatedUnion` rend obligatoire la présence des champs
 * spécifiques au type *par construction* : un `mute` sans
 * `durationSeconds` ne compile pas en TypeScript, et la validation
 * runtime rejette la même forme avec un message explicite.
 *
 * Bornes :
 *   - durationSeconds : 1 à 31 536 000 (1s à 1 an). Mute permanent
 *     interdit : un mute sans expiration n'est pas une sanction licite
 *     dans ce projet (mute = temporaire, ban = permanent).
 *   - reason : 1 à 500 caractères. Discord impose 512 max pour une
 *     raison de ban ; 500 laisse une marge pour un préfixe éventuel
 *     (ex. `[auto]`).
 *   - deleteMessageDays : 0 à 7. Plafond imposé par l'API Discord.
 */
export const sanctionTypeSchema = z.enum(['warn', 'mute', 'kick', 'ban']);

export const createSanctionSchema = z.discriminatedUnion('type', [
  z.object({
    id: z.string().min(1),
    guildId: z.string().min(1),
    userId: z.string().min(1),
    moderatorId: z.string().min(1),
    type: z.literal('warn'),
    reason: z.string().min(1).max(500),
  }),
  z.object({
    id: z.string().min(1),
    guildId: z.string().min(1),
    userId: z.string().min(1),
    moderatorId: z.string().min(1),
    type: z.literal('mute'),
    reason: z.string().min(1).max(500),
    durationSeconds: z.number().int().min(1).max(31_536_000),
    expiresAt: z.date(),
  }),
  z.object({
    id: z.string().min(1),
    guildId: z.string().min(1),
    userId: z.string().min(1),
    moderatorId: z.string().min(1),
    type: z.literal('kick'),
    reason: z.string().min(1).max(500),
  }),
  z.object({
    id: z.string().min(1),
    guildId: z.string().min(1),
    userId: z.string().min(1),
    moderatorId: z.string().min(1),
    type: z.literal('ban'),
    reason: z.string().min(1).max(500),
    deleteMessageDays: z.number().int().min(0).max(7).optional(),
  }),
]);

export type CreateSanction = z.infer<typeof createSanctionSchema>;
