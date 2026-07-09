import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test-d.ts'],
    env: {
      DISCORD_TOKEN: 'test-token',
      DISCORD_CLIENT_ID: '000000000000000000',
      DATABASE_URL: 'postgresql://u:p@pooler.supabase.com:6543/postgres',
      REDIS_URL: 'rediss://default:p@host.upstash.io:6379',
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
    },
  },
});
