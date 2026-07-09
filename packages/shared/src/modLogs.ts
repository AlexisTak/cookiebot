import { z } from 'zod';

/**
 * Schéma de config du module `mod-logs`.
 *
 * Le salon de logs vit dans la config par guild (jsonb). `logChannelId: null`
 * désactive l'envoi sans désactiver le module — le module reste togglé, prêt
 * à être reconfiguré manuellement (dashboard à venir).
 *
 * Aucune vérification d'existence du salon à la configuration : on n'a pas
 * le client Discord à ce stade. Si le salon est supprimé ensuite, la première
 * erreur d'envoi est attrapée, loggée, et les envois suivants retentent.
 *
 * Le snowflake Discord est défini comme 17 à 20 chiffres décimaux.
 */
const snowflakeRegex = /^\d{17,20}$/;

export const modLogsConfigSchema = z.object({
  logChannelId: z
    .string()
    .regex(snowflakeRegex, 'snowflake Discord invalide')
    .nullable(),
});

export type ModLogsConfig = z.infer<typeof modLogsConfigSchema>;

export const modLogsDefaultConfig: ModLogsConfig = {
  logChannelId: null,
};
