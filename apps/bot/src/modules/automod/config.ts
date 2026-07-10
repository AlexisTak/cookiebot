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
  /** Liste noire custom (regex strings, max 200 chars chacune). */
  scamLinkPatterns: z.array(z.string().min(1).max(200)).default([]),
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
  scamLinkPatterns: [],
};
