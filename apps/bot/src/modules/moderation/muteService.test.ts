import type { ModuleContext, Sanction } from '@cookiebot/shared';
import type { Guild, GuildMember } from 'discord.js';
import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchTarget } from '../../lib/permissions.js';
import { createSanction } from '../../lib/createSanction.js';
import type { ModerationConfig } from './config.js';
import { apply, remove, sweepExpired } from './muteService.js';

vi.mock('../../lib/permissions.js', () => ({
  fetchTarget: vi.fn(),
}));
vi.mock('../../lib/createSanction.js', () => ({ createSanction: vi.fn() }));

const { createSanction: mockCreate } = await import('../../lib/createSanction.js');

const GUILD_ID = '900000000000000000';
const TARGET_ID = '400000000000000000';
const MOD_ID = '300000000000000000';
const ROLE_ID = '500000000000000000';
const MUTE_ID = 'mute-1';
const FIXED_NOW = new Date('2026-07-10T12:00:00.000Z');

const config: ModerationConfig = { mutedRoleId: ROLE_ID };

function makeMember(id: string, hasRole: boolean): GuildMember {
  return {
    id,
    roles: {
      cache: { has: vi.fn(() => hasRole) },
      add: vi.fn(() => Promise.resolve()),
      remove: vi.fn(() => Promise.resolve()),
    },
  } as unknown as GuildMember;
}

function makeGuild(): Guild {
  // Sur discord.js, `guild.members` est un GuildMemberManager (non-fonction).
  // Le brief T6 utilise `vi.spyOn(guild, 'members').mockImplementation(...)`
  // pour le redéfinir dans les tests sweep — `vi.spyOn` exige une *fonction*
  // comme cible. On triche donc : on expose `members` comme un getter
  // (donc en pratique une *fonction accesseur*) que le test peut espionner
  // via `vi.spyOn(guild, 'members', 'get').mockImplementation(...)`.
  const stub = {
    id: GUILD_ID,
    name: 'CookieServer',
  } as unknown as Guild;
  Object.defineProperty(stub, 'members', {
    configurable: true,
    get: () => ({ fetch: vi.fn() }),
  });
  return stub;
}

function makeDeps(
  overrides: Partial<{
    existingMute: Sanction | null;
    target: GuildMember | null;
    throwOnAdd: boolean;
    throwOnCreate: boolean;
  }> = {},
) {
  const logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as unknown as Logger;

  const ctx = {
    client: {},
    logger,
    db: {
      guild: { upsert: vi.fn(() => Promise.resolve()) },
      sanction: {
        findActiveMute: vi.fn(() => Promise.resolve(overrides.existingMute ?? null)),
        listExpiredMutes: vi.fn(() => Promise.resolve([])),
      },
    },
  } as unknown as ModuleContext;

  vi.mocked(fetchTarget).mockResolvedValue(overrides.target ?? null);
  vi.mocked(mockCreate).mockImplementation(() => {
    if (overrides.throwOnCreate) return Promise.reject(new Error('FK violation'));
    return Promise.resolve({ id: MUTE_ID } as never);
  });

  return { ctx, logger, guild: makeGuild() };
}

beforeEach(() => {
  vi.mocked(fetchTarget).mockReset();
  vi.mocked(mockCreate).mockReset();
});

describe('MuteService.apply', () => {
  const args = {
    guildId: GUILD_ID,
    targetUserId: TARGET_ID,
    moderatorId: MOD_ID,
    durationSeconds: 3600,
    reason: 'spam',
  };

  it('refuse si mutedRoleId est null', async () => {
    const { ctx, guild } = makeDeps();
    const target = makeMember(TARGET_ID, false);

    const result = await apply(
      {
        ctx,
        getConfig: () => Promise.resolve({ mutedRoleId: null }),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      target,
    );

    expect(result.outcome).toBe('config_missing');
    expect(target.roles.add).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('refuse si la cible n\'est pas membre du serveur', async () => {
    const { ctx, guild } = makeDeps();

    const result = await apply(
      {
        ctx,
        getConfig: () => Promise.resolve(config),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      null,
    );

    expect(result.outcome).toBe('not_member');
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('ajoute le rôle, insère la sanction, retourne created', async () => {
    const { ctx, guild, logger } = makeDeps();
    const target = makeMember(TARGET_ID, false);

    const result = await apply(
      {
        ctx,
        getConfig: () => Promise.resolve(config),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      target,
    );

    expect(target.roles.add).toHaveBeenCalledWith(ROLE_ID, 'spam');
    expect(ctx.db.guild.upsert).toHaveBeenCalledWith(GUILD_ID, 'CookieServer');
    expect(mockCreate).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        type: 'mute',
        guildId: GUILD_ID,
        userId: TARGET_ID,
        moderatorId: MOD_ID,
        reason: 'spam',
        durationSeconds: 3600,
        expiresAt: new Date(FIXED_NOW.getTime() + 3600_000),
      }),
    );
    expect(result.outcome).toBe('created');
    if (result.outcome === 'created') {
      expect(result.sanction.id).toBe(MUTE_ID);
    }
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        guildId: GUILD_ID,
        userId: TARGET_ID,
        moderatorId: MOD_ID,
        durationSeconds: 3600,
      }),
      'Mute appliqué',
    );
  });

  it('idempotent : ne ré-ajoute pas le rôle si déjà présent', async () => {
    const { ctx, guild } = makeDeps();
    const target = makeMember(TARGET_ID, true);

    await apply(
      {
        ctx,
        getConfig: () => Promise.resolve(config),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      target,
    );

    expect(target.roles.add).not.toHaveBeenCalled();
    expect(mockCreate).toHaveBeenCalled(); // la sanction reste insérée
  });

  it('re-mute : insère une ligne de clôture pour l\'ancien, puis le nouveau', async () => {
    const { ctx, guild } = makeDeps();
    const target = makeMember(TARGET_ID, false);
    const existingMute: Sanction = {
      id: 'old',
      guildId: GUILD_ID,
      userId: TARGET_ID,
      moderatorId: 'old-mod',
      type: 'mute',
      reason: 'old',
      durationSeconds: 1800,
      deleteMessageDays: null,
      createdAt: new Date('2026-07-10T11:00:00.000Z'),
      expiresAt: new Date('2026-07-10T11:30:00.000Z'),
    };

    const result = await apply(
      {
        ctx,
        getConfig: () => Promise.resolve(config),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      target,
      existingMute,
    );

    // 2 appels à createSanction : 1 pour la clôture, 1 pour le nouveau.
    expect(mockCreate).toHaveBeenCalledTimes(2);

    // 1er appel : clôture
    const firstCall = vi.mocked(mockCreate).mock.calls[0]?.[1] as {
      type: string;
      durationSeconds: number;
      expiresAt: Date;
    };
    expect(firstCall.type).toBe('mute');
    expect(firstCall.durationSeconds).toBe(1);
    expect(firstCall.expiresAt.getTime()).toBeLessThan(FIXED_NOW.getTime());

    // 2e appel : nouveau mute (déjà vérifié par le test précédent)
    expect(result.outcome).toBe('created');
  });

  it('revérifie la borne 1 ≤ durationSeconds ≤ 31 536 000', async () => {
    const { ctx, guild } = makeDeps();
    const target = makeMember(TARGET_ID, false);

    await expect(
      apply(
        {
          ctx,
          getConfig: () => Promise.resolve(config),
          now: () => FIXED_NOW,
          fetchGuild: () => Promise.resolve(guild),
        },
        { ...args, durationSeconds: 31_536_001 },
        guild.name,
        target,
      ),
    ).rejects.toThrow(/hors bornes/i);

    await expect(
      apply(
        {
          ctx,
          getConfig: () => Promise.resolve(config),
          now: () => FIXED_NOW,
          fetchGuild: () => Promise.resolve(guild),
        },
        { ...args, durationSeconds: 0 },
        guild.name,
        target,
      ),
    ).rejects.toThrow(/hors bornes/i);
  });

  it('si roles.add échoue, la sanction n\'est pas insérée', async () => {
    const { ctx, guild } = makeDeps({ throwOnAdd: true });
    const target = makeMember(TARGET_ID, false);
    vi.spyOn(target.roles, 'add').mockRejectedValue(new Error('Missing Permissions'));

    await expect(
      apply(
        {
          ctx,
          getConfig: () => Promise.resolve(config),
          now: () => FIXED_NOW,
          fetchGuild: () => Promise.resolve(guild),
        },
        args,
        guild.name,
        target,
      ),
    ).rejects.toThrow(/Missing Permissions/);

    expect(mockCreate).not.toHaveBeenCalled();
    expect(ctx.logger.error).toHaveBeenCalled();
  });

  it('si la persistance échoue, le rôle est ajouté et le modo est loggué', async () => {
    const { ctx, guild, logger } = makeDeps({ throwOnCreate: true });
    const target = makeMember(TARGET_ID, false);

    const result = await apply(
      {
        ctx,
        getConfig: () => Promise.resolve(config),
        now: () => FIXED_NOW,
        fetchGuild: () => Promise.resolve(guild),
      },
      args,
      guild.name,
      target,
    );

    expect(target.roles.add).toHaveBeenCalled();
    expect(result.outcome).toBe('persistence_failed');
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.any(Error) }),
      'Sanction appliquée mais non enregistrée',
    );
  });
});

describe('MuteService.remove', () => {
  const args = {
    guildId: GUILD_ID,
    targetUserId: TARGET_ID,
    moderatorId: MOD_ID,
    reason: 'excused',
  };
  const activeMute: Sanction = {
    id: 'm-1',
    guildId: GUILD_ID,
    userId: TARGET_ID,
    moderatorId: MOD_ID,
    type: 'mute',
    reason: 'spam',
    durationSeconds: 3600,
    deleteMessageDays: null,
    createdAt: new Date('2026-07-10T11:00:00.000Z'),
    expiresAt: new Date('2026-07-10T12:00:00.000Z'),
  };

  it('refuse si aucun mute actif', async () => {
    const { ctx, guild, logger } = makeDeps();
    const target = makeMember(TARGET_ID, true);

    const result = await remove(
      { ctx, getConfig: () => Promise.resolve(config), now: () => FIXED_NOW, fetchGuild: () => Promise.resolve(guild) },
      args,
      guild.name,
      target,
      null,
    );

    expect(result).toBe('no_active_mute');
    expect(target.roles.remove).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('retire le rôle si présent, ne crée pas de ligne sanction', async () => {
    const { ctx, guild, logger } = makeDeps();
    const target = makeMember(TARGET_ID, true);

    const result = await remove(
      { ctx, getConfig: () => Promise.resolve(config), now: () => FIXED_NOW, fetchGuild: () => Promise.resolve(guild) },
      args,
      guild.name,
      target,
      activeMute,
    );

    expect(target.roles.remove).toHaveBeenCalledWith(ROLE_ID, 'excused');
    expect(mockCreate).not.toHaveBeenCalled(); // AUCUNE insertion
    expect(result).toBe('role_removed');
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ muteId: 'm-1', userId: TARGET_ID, moderatorId: MOD_ID }),
      'Mute levé',
    );
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it('log un info et continue si le rôle est déjà absent', async () => {
    const { ctx, guild, logger } = makeDeps();
    const target = makeMember(TARGET_ID, false);

    const result = await remove(
      { ctx, getConfig: () => Promise.resolve(config), now: () => FIXED_NOW, fetchGuild: () => Promise.resolve(guild) },
      args,
      guild.name,
      target,
      activeMute,
    );

    expect(target.roles.remove).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(result).toBe('role_removed');
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ muteId: 'm-1' }),
      'Mute levé (rôle déjà absent)',
    );
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it("member_left si la cible n'est plus dans la guild (mais on loggue quand même)", async () => {
    const { ctx, guild, logger } = makeDeps();

    const result = await remove(
      { ctx, getConfig: () => Promise.resolve(config), now: () => FIXED_NOW, fetchGuild: () => Promise.resolve(guild) },
      args,
      guild.name,
      null,
      activeMute,
    );

    expect(result).toBe('member_left');
    expect(mockCreate).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ muteId: 'm-1' }),
      'Mute levé (membre parti)',
    );
    expect(logger.info).toHaveBeenCalledTimes(1);
  });
});

describe('MuteService.sweepExpired', () => {
  function makeExpiredRow(id: string) {
    return { id, guildId: GUILD_ID, userId: TARGET_ID };
  }

  it('retire le rôle pour chaque mute expiré, ignore les valides', async () => {
    const { ctx, guild } = makeDeps();
    const member = makeMember(TARGET_ID, true);
    // 2 mutes expirés pour le même membre : on retire 2 fois le rôle.
    // (sweepExpired ne filtre pas : il se fie à listExpiredMutes pour
    // ne renvoyer QUE des expirés. La mention "ignore les valides" du
    // titre renvoie à ce contrat, pas à un filtrage interne.)
    const rows = [makeExpiredRow('e-1'), makeExpiredRow('e-2')];
    (ctx.db.sanction as unknown as { listExpiredMutes: () => Promise<typeof rows> }).listExpiredMutes = vi.fn(() => Promise.resolve(rows));

    // Pour cet utilisateur, le membre est trouvé.
    vi.spyOn(guild, 'members', 'get').mockImplementation((() => ({
      fetch: vi.fn(() => Promise.resolve(member)),
    })) as never);

    const count = await sweepExpired({
      ctx,
      getConfig: () => Promise.resolve(config),
      now: () => FIXED_NOW,
      fetchGuild: () => Promise.resolve(guild),
    });

    expect(count).toBe(2);
    expect(member.roles.remove).toHaveBeenCalledTimes(2);
  });

  it('skip la guild si fetchGuild retourne null', async () => {
    const { ctx } = makeDeps();
    (ctx.db.sanction as unknown as { listExpiredMutes: () => Promise<Array<{ id: string; guildId: string; userId: string }>> }).listExpiredMutes = vi.fn(() =>
      Promise.resolve([makeExpiredRow('e-1')]),
    );

    const count = await sweepExpired({
      ctx,
      getConfig: () => Promise.resolve(config),
      now: () => FIXED_NOW,
      fetchGuild: () => Promise.resolve(null),
    });

    expect(count).toBe(0);
    expect(ctx.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ guildId: GUILD_ID }),
      'Mute expiré, bot pas dans la guild',
    );
  });

  it('skip la ligne si mutedRoleId est null dans la config', async () => {
    const { ctx, guild } = makeDeps();
    const member = makeMember(TARGET_ID, true);
    (ctx.db.sanction as unknown as { listExpiredMutes: () => Promise<Array<{ id: string; guildId: string; userId: string }>> }).listExpiredMutes = vi.fn(() =>
      Promise.resolve([makeExpiredRow('e-1')]),
    );
    vi.spyOn(guild, 'members', 'get').mockImplementation((() => ({
      fetch: vi.fn(() => Promise.resolve(member)),
    })) as never);

    const count = await sweepExpired({
      ctx,
      getConfig: () => Promise.resolve({ mutedRoleId: null }),
      now: () => FIXED_NOW,
      fetchGuild: () => Promise.resolve(guild),
    });

    expect(count).toBe(0);
    expect(ctx.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ sanctionId: 'e-1' }),
      expect.stringContaining('config absente'),
    );
  });

  it('membre parti (code 10007) : log info, pas une erreur', async () => {
    const { ctx, guild } = makeDeps();
    (ctx.db.sanction as unknown as { listExpiredMutes: () => Promise<Array<{ id: string; guildId: string; userId: string }>> }).listExpiredMutes = vi.fn(() =>
      Promise.resolve([makeExpiredRow('e-1')]),
    );
    vi.spyOn(guild, 'members', 'get').mockImplementation((() => ({
      fetch: vi.fn(() => Promise.reject(Object.assign(new Error('Unknown Member'), { code: 10007 }))),
    })) as never);

    const count = await sweepExpired({
      ctx,
      getConfig: () => Promise.resolve(config),
      now: () => FIXED_NOW,
      fetchGuild: () => Promise.resolve(guild),
    });

    expect(count).toBe(0);
    expect(ctx.logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ muteId: 'e-1' }),
      'Mute expiré, membre parti',
    );
  });
});
