import type { Sql } from 'postgres';
import type { ModuleStateRepo } from '@cookiebot/shared';

export function createModuleStateRepo(
  sql: Sql,
): { moduleState: ModuleStateRepo } {
  return {
    moduleState: {
      async listEnabled(guildId: string): Promise<string[]> {
        const rows = await sql<{ module_name: string }[]>`
          select module_name
          from guild_module_state
          where guild_id = ${guildId} and enabled = true
        `;
        return rows.map((row) => row.module_name);
      },

      async upsert(guildId: string, moduleName: string, enabled: boolean): Promise<void> {
        await sql`
          insert into guild_module_state (guild_id, module_name, enabled)
          values (${guildId}, ${moduleName}, ${enabled})
          on conflict (guild_id, module_name)
          do update set enabled = excluded.enabled
        `;
      },
    },
  };
}
