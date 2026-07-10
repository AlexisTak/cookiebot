import { z } from 'zod';

/**
 * Config du module `moderation`.
 *
 * `mutedRoleId` est l'ID du rôle à attribuer aux membres mutés. Doit être
 * un snowflake Discord (17-20 chiffres) ou `null` si l'admin n'a pas
 * encore configuré le rôle. La validation regex évite un appel Discord
 * pour rejeter une saisie erronée depuis le dashboard.
 */
export const moderationConfigSchema = z.object({
  mutedRoleId: z.string().regex(/^\d{17,20}$/).nullable(),
});

export type ModerationConfig = z.infer<typeof moderationConfigSchema>;
