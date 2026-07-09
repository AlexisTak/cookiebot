import { z } from 'zod';

const envSchema = z.object({
  DISCORD_TOKEN: z.string().min(1),
  DISCORD_CLIENT_ID: z.string().min(1),
  DISCORD_DEV_GUILD_ID: z.string().min(1).optional(),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Valide la source d'environnement fournie.
 *
 * Le message d'erreur ne contient que les NOMS des variables fautives.
 * Les valeurs ne sont jamais interpolées : un .env mal formé ne doit pas
 * faire fuiter un mot de passe de base de production dans les logs ou
 * dans une stack trace.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const names = result.error.issues
      .map((issue) => issue.path.join('.'))
      .filter((name) => name.length > 0);
    const unique = [...new Set(names)].sort();
    throw new Error(
      `Configuration d'environnement invalide. Variables en cause : ${unique.join(', ')}. ` +
        `Voir .env.example.`,
    );
  }

  return result.data;
}
