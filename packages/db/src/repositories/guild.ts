import type { Sql } from 'postgres';
import type { GuildRepo } from '@cookiebot/shared';

export function createGuildRepo(sql: Sql): { guild: GuildRepo } {
  return {
    guild: {
      async upsert(id: string, name: string): Promise<void> {
        await sql`
          insert into guild (id, name)
          values (${id}, ${name})
          on conflict (id) do update set name = excluded.name
        `;
      },
    },
  };
}
