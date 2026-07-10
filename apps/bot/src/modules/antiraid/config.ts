// apps/bot/src/modules/antiraid/config.ts
import { GuildVerificationLevel } from 'discord.js';
import { z } from 'zod';

const snowflakeRegex = /^\d{17,20}$/;

export const antiraidConfigSchema = z.object({
  /** Sans salon d'alerte, le module ne peut rien signaler : il reste inerte. */
  alertChannelId: z.string().regex(snowflakeRegex, 'snowflake Discord invalide').nullable().default(null),
  /** Largeur de la fenêtre glissante de joins. */
  joinWindowSeconds: z.number().int().min(5).max(600).default(30),
  /** Nombre de joins dans la fenêtre pour armer la détection. */
  joinThreshold: z.number().int().min(2).max(100).default(10),
  /** En-deçà de cet âge, un compte est « récent ». */
  youngAccountHours: z.number().int().min(1).max(720).default(24),
  /** Part du lot qui doit être récente pour confirmer le raid. */
  youngAccountRatio: z.number().min(0).max(1).default(0.7),
  /**
   * Anti-tempête d'alertes. Minimum 1 : Redis rejette `SET ... EX 0`
   * (« invalid expire time »), donc un 0 ferait crasher le chemin d'alerte.
   */
  alertCooldownSeconds: z.number().int().min(1).max(3600).default(300),
  /** Plafonne les cibles d'un kick/ban déclenché depuis un bouton. */
  maxBatchSize: z.number().int().min(1).max(100).default(50),
  /**
   * Niveau restauré à la levée du lockdown.
   *
   * Aucun état runtime n'est persisté : on ne capture pas le niveau antérieur,
   * on restaure celui-ci. Le bot peut donc redémarrer en plein lockdown sans
   * rien perdre, au prix assumé que la levée restaure le niveau *configuré*.
   */
  normalVerificationLevel: z
    .nativeEnum(GuildVerificationLevel)
    .default(GuildVerificationLevel.Medium),
});

export type AntiraidConfig = z.infer<typeof antiraidConfigSchema>;

export const antiraidDefaultConfig: AntiraidConfig = {
  alertChannelId: null,
  joinWindowSeconds: 30,
  joinThreshold: 10,
  youngAccountHours: 24,
  youngAccountRatio: 0.7,
  alertCooldownSeconds: 300,
  maxBatchSize: 50,
  normalVerificationLevel: GuildVerificationLevel.Medium,
};
