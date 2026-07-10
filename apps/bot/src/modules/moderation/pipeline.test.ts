import type { ModuleContext } from '@cookiebot/shared';
import { PermissionFlagsBits, type ChatInputCommandInteraction } from 'discord.js';
import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executeSanction } from './pipeline.js';
import type { SanctionSpec } from './specs.js';

vi.mock('../../lib/createSanction.js', () => ({ createSanction: vi.fn() }));
vi.mock('./dm.js', () => ({ tryDm: vi.fn() }));

const { createSanction } = await import('../../lib/createSanction.js');
const { tryDm } = await import('./dm.js');

const GUILD_ID = '900000000000000000';
const MOD_ID = '300000000000000000';
const TARGET_ID = '400000000000000000';
const BOT_ID = '100000000000000000';

/** Journal d'ordre : plusieurs tests vérifient une séquence, pas une présence. */
const calls: string[] = [];

function member(id: string, position: number) {
  return { id, roles: { highest: { position } }, permissions: { has: () => true } };
}

interface HarnessOpts {
  fetchTarget?: () => Promise<unknown>;
  apply?: SanctionSpec['apply'];
  requiresPresentMember?: boolean;
  targetId?: string;
}

function harness(o: HarnessOpts = {}) {
  const guild = {
    id: GUILD_ID,
    name: 'CookieServer',
    ownerId: '200000000000000000',
    members: {
      me: member(BOT_ID, 10),
      fetch: vi.fn((id: string) => {
        // Le pipeline fetch la cible, puis le modérateur.
        if (id === MOD_ID) return Promise.resolve(member(MOD_ID, 8));
        return (o.fetchTarget ?? (() => Promise.resolve(member(TARGET_ID, 5))))();
      }),
    },
    bans: { create: vi.fn() },
    roles: {
      comparePositions: (a: { position: number }, b: { position: number }) =>
        a.position - b.position,
    },
  };

  const interaction = {
    guild,
    guildId: GUILD_ID,
    user: { id: MOD_ID },
    options: { getUser: vi.fn(() => ({ id: o.targetId ?? TARGET_ID })) },
    deferReply: vi.fn(() => {
      calls.push('deferReply');
      return Promise.resolve();
    }),
    editReply: vi.fn(() => Promise.resolve()),
    reply: vi.fn(() => Promise.resolve()),
  } as unknown as ChatInputCommandInteraction;

  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn() } as unknown as Logger;

  const ctx = {
    client: {},
    logger,
    db: {
      guild: {
        upsert: vi.fn(() => {
          calls.push('upsert');
          return Promise.resolve();
        }),
      },
    },
  } as unknown as ModuleContext;

  const spec: SanctionSpec = {
    type: 'ban',
    permission: PermissionFlagsBits.BanMembers,
    requiresPresentMember: o.requiresPresentMember ?? false,
    apply: vi.fn(
      o.apply ??
        (() => {
          calls.push('apply');
          return Promise.resolve();
        }),
    ),
  };

  return { ctx, interaction, spec, guild, logger };
}

const unknownMember = () => Object.assign(new Error('Unknown Member'), { code: 10007 });

beforeEach(() => {
  calls.length = 0;
  vi.mocked(tryDm).mockReset();
  vi.mocked(tryDm).mockImplementation(() => {
    calls.push('tryDm');
    return Promise.resolve(true);
  });
  vi.mocked(createSanction).mockReset();
  vi.mocked(createSanction).mockImplementation(() => {
    calls.push('createSanction');
    return Promise.resolve({} as never);
  });
});

const opts = { reason: 'raid' };

function lastReply(interaction: ChatInputCommandInteraction): string {
  const call = vi.mocked(interaction.editReply).mock.calls.at(-1)?.[0] as { content: string };
  return call.content;
}

describe('executeSanction', () => {
  it('appelle deferReply en premier', async () => {
    const h = harness();
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(calls[0]).toBe('deferReply');
  });

  // Vérifie un ORDRE, pas une présence : après un ban il n'y a plus de serveur
  // commun, donc le DM doit partir avant l'action.
  it('tente le DM AVANT apply', async () => {
    const h = harness();
    await executeSanction(h.ctx, h.interaction, h.spec, opts);
    expect(calls.indexOf('tryDm')).toBeLessThan(calls.indexOf('apply'));
  });

  it('un DM en échec n’empêche pas la sanction', async () => {
    vi.mocked(tryDm).mockResolvedValue(false);
    const h = harness();

    await executeSanction(h.ctx, h.interaction, h.spec, opts);

    expect(h.spec.apply).toHaveBeenCalled();
    expect(createSanction).toHaveBeenCalled();
    expect(lastReply(h.interaction)).toContain('DM');
  });

  it('apply en échec → createSanction jamais appelé', async () => {
    const h = harness({ apply: () => Promise.reject(new Error('Missing Permissions')) });

    await executeSanction(h.ctx, h.interaction, h.spec, opts);

    expect(createSanction).not.toHaveBeenCalled();
    expect(h.logger.error).toHaveBeenCalled();
  });

  // sanction.guild_id references guild(id) : sans upsert, l'insertion viole la FK.
  it('appelle db.guild.upsert AVANT createSanction', async () => {
    const h = harness();

    await executeSanction(h.ctx, h.interaction, h.spec, opts);

    expect(h.ctx.db.guild.upsert).toHaveBeenCalledWith(GUILD_ID, 'CookieServer');
    expect(calls.indexOf('upsert')).toBeLessThan(calls.indexOf('createSanction'));
  });

  it('insertion en échec → action faite, modérateur prévenu, pas d’exception', async () => {
    vi.mocked(createSanction).mockRejectedValue(new Error('FK violation'));
    const h = harness();

    await expect(executeSanction(h.ctx, h.interaction, h.spec, opts)).resolves.toBeUndefined();

    expect(h.spec.apply).toHaveBeenCalled();
    expect(h.logger.error).toHaveBeenCalled();
    expect(lastReply(h.interaction)).toContain('enregistrée');
  });

  it('requiresPresentMember + cible absente → refus, aucune action', async () => {
    const h = harness({
      requiresPresentMember: true,
      fetchTarget: () => Promise.reject(unknownMember()),
    });

    await executeSanction(h.ctx, h.interaction, h.spec, opts);

    expect(h.spec.apply).not.toHaveBeenCalled();
    expect(createSanction).not.toHaveBeenCalled();
  });

  it('cible absente + requiresPresentMember=false → hackban autorisé', async () => {
    const h = harness({
      requiresPresentMember: false,
      fetchTarget: () => Promise.reject(unknownMember()),
    });

    await executeSanction(h.ctx, h.interaction, h.spec, opts);

    expect(h.spec.apply).toHaveBeenCalled();
    expect(createSanction).toHaveBeenCalled();
  });

  // Un `.catch(() => null)` nu confondrait « absent » et « Discord en panne »,
  // et bannirait sur une coupure réseau.
  it('fetch échouant sur un code ≠ 10007 → aucune sanction', async () => {
    const outage = Object.assign(new Error('Service Unavailable'), { code: 0 });
    const h = harness({ fetchTarget: () => Promise.reject(outage) });

    await executeSanction(h.ctx, h.interaction, h.spec, opts);

    expect(h.spec.apply).not.toHaveBeenCalled();
    expect(createSanction).not.toHaveBeenCalled();
    expect(h.logger.error).toHaveBeenCalled();
  });

  it('un refus de permission est renvoyé en message français', async () => {
    // La cible est le modérateur lui-même → refus 'self'.
    const h = harness({ requiresPresentMember: true, targetId: MOD_ID });

    await executeSanction(h.ctx, h.interaction, h.spec, opts);

    expect(h.spec.apply).not.toHaveBeenCalled();
    expect(lastReply(h.interaction)).toContain('toi-même');
  });

  it('le succès mentionne la cible et ne signale aucune dégradation', async () => {
    const h = harness();

    await executeSanction(h.ctx, h.interaction, h.spec, opts);

    const reply = lastReply(h.interaction);
    expect(reply).toContain(`<@${TARGET_ID}>`);
    expect(reply).toContain('banni');
    expect(reply).not.toContain('DM');
  });
});
