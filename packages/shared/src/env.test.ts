import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const valid = {
  DISCORD_TOKEN: 'token-secret-abc',
  DISCORD_CLIENT_ID: '123456789012345678',
  DATABASE_URL: 'postgresql://u:p@pooler.supabase.com:6543/postgres',
  REDIS_URL: 'rediss://default:p@host.upstash.io:6379',
  NODE_ENV: 'test',
  LOG_LEVEL: 'error',
};

describe('parseEnv', () => {
  it('accepte un environnement valide', () => {
    const env = parseEnv(valid);
    expect(env.DISCORD_CLIENT_ID).toBe('123456789012345678');
    expect(env.NODE_ENV).toBe('test');
  });

  it('applique les valeurs par défaut de NODE_ENV et LOG_LEVEL', () => {
    const { NODE_ENV, LOG_LEVEL, ...rest } = valid;
    const env = parseEnv(rest);
    expect(env.NODE_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('rejette une variable manquante en nommant la variable', () => {
    const { DISCORD_TOKEN, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrowError(/DISCORD_TOKEN/);
  });

  it('rejette une variable au mauvais type', () => {
    expect(() => parseEnv({ ...valid, LOG_LEVEL: 'verbose' })).toThrowError(/LOG_LEVEL/);
  });

  it("ne divulgue jamais la valeur d'une variable dans l'erreur", () => {
    try {
      parseEnv({ ...valid, DISCORD_TOKEN: '' });
      expect.unreachable('parseEnv aurait dû lever');
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('DISCORD_TOKEN');
      expect(message).not.toContain('token-secret-abc');
    }
  });

  it("ne divulgue pas les valeurs des variables valides quand une autre échoue", () => {
    try {
      parseEnv({ ...valid, REDIS_URL: 'not-a-url' });
      expect.unreachable('parseEnv aurait dû lever');
    } catch (error) {
      expect((error as Error).message).not.toContain('token-secret-abc');
      expect((error as Error).message).not.toContain('not-a-url');
    }
  });
});
