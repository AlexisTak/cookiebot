import type postgres from 'postgres';
import type { Sql } from 'postgres';
import type { GuildConfigRepo } from '@cookiebot/shared';

export function createGuildConfigRepo(
  sql: Sql,
): { guildConfig: GuildConfigRepo } {
  return {
    guildConfig: {
      async find(guildId: string, moduleName: string): Promise<unknown | null> {
        const rows = await sql<{ config: unknown }[]>`
          select config
          from guild_config
          where guild_id = ${guildId} and module_name = ${moduleName}
        `;
        return rows[0]?.config ?? null;
      },

      async upsert(guildId: string, moduleName: string, config: unknown): Promise<void> {
        await sql`
          insert into guild_config (guild_id, module_name, config, updated_at)
          values (${guildId}, ${moduleName}, ${sql.json(config as postgres.JSONValue)}, now())
          on conflict (guild_id, module_name)
          do update set config = excluded.config, updated_at = now()
        `;
      },
    },
  };
}
