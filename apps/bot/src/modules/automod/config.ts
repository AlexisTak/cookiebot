// apps/bot/src/modules/automod/config.ts
import { z } from 'zod';

const Snowflake = z.string().regex(/^\d{17,20}$/);

export const automodConfigSchema = z.object({
  /** Rôles bypass (modérateurs qui testent l'automod, par exemple). */
  bypassRoleIds: z.array(Snowflake).default([]),
  /** Salons désactivés (opt-out). */
  disabledChannels: z.array(Snowflake).default([]),
  /** Règles activées. Toutes true par défaut (cohérent avec l'opt-out). */
  rules: z
    .object({
      massMention: z.boolean().default(true),
      massCaps: z.boolean().default(true),
      characterFlood: z.boolean().default(true),
      lineFlood: z.boolean().default(true),
      scamLinks: z.boolean().default(true),
      ghostPing: z.boolean().default(true),
    })
    .default({}),
  /** Mute appliqué quand une règle se déclenche. */
  mute: z
    .object({
      enabled: z.boolean().default(true),
      duration: z.string().regex(/^\d+[smhd]$/).default('15m'),
    })
    .default({}),
  /**
   * Liste noire custom : sous-chaînes littérales, pas des regex.
   *
   * Une regex fournie par un admin serait compilée et exécutée contre le contenu
   * de chaque message, sur un process partagé entre toutes les guilds : une regex
   * à backtracking catastrophique (`(a+)+$`) y bloquerait l'event loop pour tout
   * le monde. Une sous-chaîne littérale se compare en temps linéaire, donc le
   * problème n'existe pas par construction.
   *
   * Les entrées sont normalisées (trim + lowercase) pour que la comparaison dans
   * `scamLinksRule` puisse être une simple `includes` sur le contenu lowercase.
   *
   * `min(4)` évite qu'une entrée trop courte (`com`, `.fr`) ne matche presque
   * tous les messages : la règle supprime et mute, donc une entrée trop large
   * provoquerait un mute de masse. `max(50)` borne le coût de la boucle sur le
   * chemin chaud.
   */
  scamLinkBlocklist: z
    .array(
      z
        .string()
        .transform((s) => s.trim().toLowerCase())
        .pipe(z.string().min(4).max(200)),
    )
    .max(50)
    .transform((entries) => [...new Set(entries)])
    .default([]),
});

export type AutomodConfig = z.infer<typeof automodConfigSchema>;

export const automodDefaultConfig: AutomodConfig = {
  bypassRoleIds: [],
  disabledChannels: [],
  rules: {
    massMention: true,
    massCaps: true,
    characterFlood: true,
    lineFlood: true,
    scamLinks: true,
    ghostPing: true,
  },
  mute: { enabled: true, duration: '15m' },
  scamLinkBlocklist: [],
};
