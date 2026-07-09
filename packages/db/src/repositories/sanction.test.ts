import { describe, expect, it, beforeEach } from 'vitest';
import type { Sql } from 'postgres';
import { createSanctionRepo } from './sanction.js';
import type {
  Sanction,
  CreateSanctionInput,
  SanctionType,
} from '@cookiebot/shared';

/**
 * `postgres.js` expose `sql` comme un *tagged template function* qui
 * retourne aussi une Promise (`then`). On a besoin d'un fake qui :
 *   1. agit comme un template tag (reçoit `strings` et `values`)
 *   2. expose un `.then` pour que `await` fonctionne
 *   3. enregistre l'appel pour qu'on puisse l'inspecter dans les tests
 *   4. retourne des lignes pré-câblées
 *
 * `sql` est typé comme une *union* de surcharges par `unsafe`-tag. On
 * caste en `any` à l'intérieur de `query` parce qu'on n'utilise pas
 * les surcharges individuellement, on stubbe la fonction entière.
 */
type Row = {
  id: string;
  guild_id: string;
  user_id: string;
  moderator_id: string;
  type: SanctionType;
  reason: string;
  duration_seconds: number | null;
  delete_message_days: number | null;
  created_at: Date;
  expires_at: Date | null;
};

interface RecordedQuery {
  sql: string;
  values: unknown[];
}

function createFakeSql(cannedRows: Row[] = []): { sql: Sql; queries: RecordedQuery[] } {
  const queries: RecordedQuery[] = [];

  // Le `as unknown as Sql` est nécessaire : on ne peut pas typer
  // finement un fake pour `postgres.js` qui est une union de surcharges.
  // Le repo n'utilise que la surface `sql<...>``strings`...
  const sql = ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const sqlText = strings.join('?');
    queries.push({ sql: sqlText, values });
    return Promise.resolve(cannedRows);
  }) as unknown as Sql;

  return { sql, queries };
}

const baseInput: CreateSanctionInput = {
  id: 'sanction-1',
  guildId: 'guild-1',
  userId: 'user-1',
  moderatorId: 'mod-1',
  type: 'warn',
  reason: 'spam',
};

function rowFromInput(input: CreateSanctionInput, overrides: Partial<Row> = {}): Row {
  return {
    id: input.id,
    guild_id: input.guildId,
    user_id: input.userId,
    moderator_id: input.moderatorId,
    type: input.type,
    reason: input.reason,
    duration_seconds: input.durationSeconds ?? null,
    delete_message_days: input.deleteMessageDays ?? null,
    created_at: new Date('2026-07-09T12:00:00Z'),
    expires_at: input.expiresAt ?? null,
    ...overrides,
  };
}

describe('createSanctionRepo', () => {
  let queries: RecordedQuery[];
  let repo: ReturnType<typeof createSanctionRepo>['sanction'];

  beforeEach(() => {
    queries = [];
  });

  describe('create', () => {
    it('insère un warn et retourne la ligne avec createdAt', async () => {
      const canned = [rowFromInput(baseInput)];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.create(baseInput);

      expect(result.id).toBe('sanction-1');
      expect(result.guildId).toBe('guild-1');
      expect(result.type).toBe('warn');
      expect(result.createdAt).toBeInstanceOf(Date);
      expect(queries).toHaveLength(1);
      expect(queries[0]?.sql).toContain('insert into sanction');
      expect(queries[0]?.sql).toContain('returning *');
    });

    it('insère un mute avec durationSeconds et expiresAt', async () => {
      const muteInput: CreateSanctionInput = {
        ...baseInput,
        type: 'mute',
        reason: 'flood',
        durationSeconds: 3600,
        expiresAt: new Date('2026-07-09T13:00:00Z'),
      };
      const canned = [rowFromInput(muteInput)];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.create(muteInput);

      expect(result.type).toBe('mute');
      expect(result.durationSeconds).toBe(3600);
      expect(result.expiresAt).toEqual(new Date('2026-07-09T13:00:00Z'));
      expect(queries[0]?.values).toContain(3600);
    });

    it('insère un ban avec deleteMessageDays', async () => {
      const banInput: CreateSanctionInput = {
        ...baseInput,
        type: 'ban',
        reason: 'scam',
        deleteMessageDays: 7,
      };
      const canned = [rowFromInput(banInput)];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.create(banInput);

      expect(result.type).toBe('ban');
      expect(result.deleteMessageDays).toBe(7);
      expect(queries[0]?.values).toContain(7);
    });
  });

  describe('listByUser', () => {
    it('retourne les sanctions triées desc par createdAt et applique le limit', async () => {
      const canned = [
        rowFromInput(baseInput, { id: 's1', created_at: new Date('2026-07-09T10:00:00Z') }),
        rowFromInput(baseInput, { id: 's2', created_at: new Date('2026-07-08T10:00:00Z') }),
      ];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.listByUser('guild-1', 'user-1', 10);

      expect(result).toHaveLength(2);
      expect(result[0]?.id).toBe('s1');
      expect(result[1]?.id).toBe('s2');
      expect(queries[0]?.sql).toContain('order by created_at desc');
      expect(queries[0]?.values).toContain(10);
    });

    it('utilise le limit par défaut de 50', async () => {
      const { sql, queries: q } = createFakeSql([]);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      await repo.listByUser('guild-1', 'user-1');

      expect(queries[0]?.values).toContain(50);
    });
  });

  describe('findActiveMute', () => {
    it('retourne la sanction si expiresAt est dans le futur', async () => {
      const futureMute = rowFromInput(
        { ...baseInput, type: 'mute', durationSeconds: 3600 },
        { expires_at: new Date('2027-01-01T00:00:00Z') },
      );
      const { sql, queries: q } = createFakeSql([futureMute]);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.findActiveMute('guild-1', 'user-1');

      expect(result).not.toBeNull();
      expect(result?.type).toBe('mute');
      expect(queries[0]?.sql).toContain("type = 'mute'");
      expect(queries[0]?.sql).toContain('expires_at > now()');
    });

    it('retourne null si expiresAt est dans le passé', async () => {
      const { sql, queries: q } = createFakeSql([]);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.findActiveMute('guild-1', 'user-1');

      expect(result).toBeNull();
    });

    it('ignore les sanctions d autres types (warn/ban)', async () => {
      const { sql, queries: q } = createFakeSql([]);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.findActiveMute('guild-1', 'user-1');

      expect(result).toBeNull();
      // Le filtre est dans la requête — le fake renvoie 0 ligne, mais
      // on vérifie que la clause WHERE exclut explicitement warn/ban.
      expect(queries[0]?.sql).toContain("type = 'mute'");
    });
  });

  describe('listByGuild', () => {
    it('filtre par since et applique limit', async () => {
      const since = new Date('2026-07-01T00:00:00Z');
      const canned = [rowFromInput(baseInput)];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.listByGuild('guild-1', { since, limit: 25 });

      expect(result).toHaveLength(1);
      expect(queries[0]?.sql).toContain('created_at >=');
      expect(queries[0]?.values).toContain(since);
      expect(queries[0]?.values).toContain(25);
    });

    it('sans since renvoie tout (jusqu a limit)', async () => {
      const canned = [rowFromInput(baseInput)];
      const { sql, queries: q } = createFakeSql(canned);
      queries = q;
      repo = createSanctionRepo(sql).sanction;

      const result = await repo.listByGuild('guild-1');

      expect(result).toHaveLength(1);
      expect(queries[0]?.sql).not.toContain('created_at >=');
      // limit par défaut = 100
      expect(queries[0]?.values).toContain(100);
    });
  });
});
