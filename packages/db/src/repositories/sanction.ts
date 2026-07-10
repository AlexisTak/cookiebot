import type { Sql } from 'postgres';
import type { Sanction, SanctionRepo, CreateSanctionInput } from '@cookiebot/shared';

/**
 * Convertit une ligne SQL (snake_case) en entité Sanction (camelCase).
 * La base utilise `created_at`, `expires_at`, etc. — le reste du code
 * manipule des `Date` et des `number` ou `null` typés.
 */
function mapRow(row: SanctionRow): Sanction {
  return {
    id: row.id,
    guildId: row.guild_id,
    userId: row.user_id,
    moderatorId: row.moderator_id,
    type: row.type,
    reason: row.reason,
    durationSeconds: row.duration_seconds,
    deleteMessageDays: row.delete_message_days,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

interface SanctionRow {
  id: string;
  guild_id: string;
  user_id: string;
  moderator_id: string;
  type: 'warn' | 'mute' | 'kick' | 'ban';
  reason: string;
  duration_seconds: number | null;
  delete_message_days: number | null;
  created_at: Date;
  expires_at: Date | null;
}

export function createSanctionRepo(sql: Sql): { sanction: SanctionRepo } {
  return {
    sanction: {
      async create(input: CreateSanctionInput): Promise<Sanction> {
        const rows = await sql<SanctionRow[]>`
          insert into sanction (
            id, guild_id, user_id, moderator_id, type, reason,
            duration_seconds, delete_message_days, expires_at
          )
          values (
            ${input.id},
            ${input.guildId},
            ${input.userId},
            ${input.moderatorId},
            ${input.type},
            ${input.reason},
            ${input.durationSeconds ?? null},
            ${input.deleteMessageDays ?? null},
            ${input.expiresAt ?? null}
          )
          returning *
        `;
        const row = rows[0];
        if (!row) {
          throw new Error('create : aucune ligne retournée par RETURNING');
        }
        return mapRow(row);
      },

      async listByUser(guildId: string, userId: string, limit = 50): Promise<Sanction[]> {
        const rows = await sql<SanctionRow[]>`
          select *
          from sanction
          where guild_id = ${guildId} and user_id = ${userId}
          order by created_at desc
          limit ${limit}
        `;
        return rows.map(mapRow);
      },

      async findActiveMute(guildId: string, userId: string): Promise<Sanction | null> {
        const rows = await sql<SanctionRow[]>`
          select *
          from sanction
          where guild_id = ${guildId}
            and user_id = ${userId}
            and type = 'mute'
            and (expires_at is null or expires_at > now())
          order by created_at desc
          limit 1
        `;
        const row = rows[0];
        return row ? mapRow(row) : null;
      },

      async listByGuild(
        guildId: string,
        opts: { since?: Date; limit?: number } = {},
      ): Promise<Sanction[]> {
        const limit = opts.limit ?? 100;
        const rows = opts.since
          ? await sql<SanctionRow[]>`
              select *
              from sanction
              where guild_id = ${guildId} and created_at >= ${opts.since}
              order by created_at desc
              limit ${limit}
            `
          : await sql<SanctionRow[]>`
              select *
              from sanction
              where guild_id = ${guildId}
              order by created_at desc
              limit ${limit}
            `;
        return rows.map(mapRow);
      },

      async listExpiredMutes(limit: number) {
        const rows = await sql<Array<{ id: string; guild_id: string; user_id: string }>>`
          select id, guild_id, user_id
          from sanction
          where type = 'mute'
            and expires_at is not null
            and expires_at <= now()
          order by expires_at asc
          limit ${limit}
        `;
        return rows.map((r) => ({ id: r.id, guildId: r.guild_id, userId: r.user_id }));
      },
    },
  };
}
