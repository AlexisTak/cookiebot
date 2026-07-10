import type { ModuleContext } from '@cookiebot/shared';
import { type ChatInputCommandInteraction, type Guild, type GuildMember } from 'discord.js';
import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ModerationError, assertCanModerate, fetchTarget } from '../../lib/permissions.js';
import { muteMember, remove, type MuteDeps } from './muteService.js';
import { handleMute, handleUnmute } from './handlers.js';
import type { ModerationConfig } from './config.js';

vi.mock('../../lib/permissions.js', () => ({
  ModerationError: class ModerationError extends Error {
    readonly refusal: string;
    constructor(refusal: string) {
      super(refusal);
      this.name = 'ModerationError';
      this.refusal = refusal;
    }
  },
  REFUSAL_MESSAGES: {
    self: 'Tu ne peux pas te sanctionner toi-même.',
    bot_self: 'Je ne peux pas me sanctionner moi-même.',
    guild_owner: 'Le propriétaire du serveur ne peut pas être sanctionné.',
    bot_missing_perm: "Je n'ai pas la permission Discord nécessaire pour cette action.",
    bot_hierarchy: 'Mon rôle le plus élevé est en dessous de celui de la cible.',
    mod_hierarchy: 'Ton rôle le plus élevé est en dessous de celui de la cible.',
  },
  assertCanModerate: vi.fn(),
  fetchTarget: vi.fn(),
}));
vi.mock('./muteService.js', () => ({
  muteMember: vi.fn(),
  remove: vi.fn(),
}));

const GUILD_ID = '900000000000000000';
const TARGET_ID = '400000000000000000';
const MOD_ID = '300000000000000000';
const ROLE_ID = '500000000000000000';
const config: ModerationConfig = { mutedRoleId: ROLE_ID };

function makeGuild(overrides: Partial<{ ownerId: string; botPosition: number; modPosition: number; targetPosition: number; hasMe: boolean }> = {}) {
  const ownerId = overrides.ownerId ?? '100000000000000001';
  return {
    id: GUILD_ID,
    name: 'CookieServer',
    ownerId,
    members: {
      // B1 fix : le vrai GuildMember expose `me.permissions.has(perm)`.
      // assertCanModerate (lib/permissions.ts:60) lit `me.permissions.has(permission)`.
      // Sans `permissions`, TypeError à l'exécution.
      me: overrides.hasMe === false
        ? null
        : {
            id: '100000000000000002',
            roles: { highest: { position: overrides.botPosition ?? 10 } },
            permissions: { has: vi.fn(() => true) },
          },
      fetch: vi.fn((id: string) => {
        if (id === MOD_ID) return Promise.resolve({ id, roles: { highest: { position: overrides.modPosition ?? 8 } } });
        return Promise.resolve({ id, roles: { highest: { position: overrides.targetPosition ?? 5 } } });
      }),
    },
    roles: {
      comparePositions: (a: { position: number }, b: { position: number }) => a.position - b.position,
    },
  } as unknown as Guild;
}

function makeInteraction(opts: { guildId?: string | null; durationStr?: string; reasonStr?: string; targetId?: string } = {}) {
  const calls: { name: string; payload?: unknown }[] = [];
  const interaction = {
    guild: opts.guildId === null ? null : makeGuild(),
    guildId: opts.guildId === null ? null : (opts.guildId ?? GUILD_ID),
    user: { id: MOD_ID },
    options: {
      getUser: vi.fn(() => ({ id: opts.targetId ?? TARGET_ID })),
      getString: vi.fn((name: string) => {
        if (name === 'duration') return opts.durationStr ?? '1h';
        if (name === 'reason') return opts.reasonStr ?? 'spam';
        return null;
      }),
    },
    deferReply: vi.fn(() => { calls.push({ name: 'deferReply' }); return Promise.resolve(); }),
    editReply: vi.fn((payload) => { calls.push({ name: 'editReply', payload }); return Promise.resolve(); }),
    reply: vi.fn((payload) => { calls.push({ name: 'reply', payload }); return Promise.resolve(); }),
  } as unknown as ChatInputCommandInteraction;
  return { interaction, calls };
}

function makeCtx(): { ctx: ModuleContext; logger: Logger } {
  const logger = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
  } as unknown as Logger;
  const ctx = {
    logger,
    db: {
      sanction: {
        findActiveMute: vi.fn(() => Promise.resolve(null)),
      },
    },
  } as unknown as ModuleContext;
  return { ctx, logger };
}

function makeDeps(ctx: ModuleContext): MuteDeps {
  return {
    ctx,
    getConfig: vi.fn(() => Promise.resolve(config)),
    now: () => new Date('2026-07-10T12:00:00.000Z'),
    fetchGuild: vi.fn(() => Promise.resolve(null)),
  };
}

beforeEach(() => {
  vi.mocked(fetchTarget).mockReset();
  vi.mocked(assertCanModerate).mockReset();
  vi.mocked(muteMember).mockReset();
  vi.mocked(remove).mockReset();
});

describe('handleMute', () => {
  it('refuse hors serveur', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction({ guildId: null });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect(calls[0]?.name).toBe('reply');
    expect((calls[0]?.payload as { content: string }).content).toMatch(/serveur/i);
  });

  it('refuse si duration invalide', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction({ durationStr: '5x' });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect(calls[0]?.name).toBe('deferReply');
    expect((calls[1]?.payload as { content: string }).content).toMatch(/invalide/i);
    expect(muteMember).not.toHaveBeenCalled();
  });

  it('refuse si la cible n\'est pas membre', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(fetchTarget).mockResolvedValue(null);

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/membre/i);
    expect(muteMember).not.toHaveBeenCalled();
  });

  it('refuse si assertCanModerate lève (mod_hierarchy)', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(fetchTarget).mockResolvedValue({ id: TARGET_ID } as GuildMember);
    // B2 fix : handler n'attrape QUE ModerationError. Un Error plain re-throw
    // et le test n'atteindrait pas editReply. On throw ModerationError pour
    // que le handler intercepte et traduise en REFUSAL_MESSAGES['mod_hierarchy'].
    vi.mocked(assertCanModerate).mockImplementation(() => {
      throw new ModerationError('mod_hierarchy');
    });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/rôle/i);
    expect(muteMember).not.toHaveBeenCalled();
  });

  it('appelle muteMember et affiche la confirmation', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(fetchTarget).mockResolvedValue({ id: TARGET_ID } as GuildMember);
    vi.mocked(muteMember).mockResolvedValue({ outcome: 'created', sanction: { id: 'm-1' } as never });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect(muteMember).toHaveBeenCalledTimes(1);
    const reply = (calls.at(-1)?.payload as { content: string }).content;
    expect(reply).toMatch(/muté/);
  });

  it('avertit si la persistance a échoué', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(fetchTarget).mockResolvedValue({ id: TARGET_ID } as GuildMember);
    vi.mocked(muteMember).mockResolvedValue({ outcome: 'persistence_failed' });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/enregistrée/);
  });

  it('avertit si la config n\'est pas configurée', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(fetchTarget).mockResolvedValue({ id: TARGET_ID } as GuildMember);
    vi.mocked(muteMember).mockResolvedValue({ outcome: 'config_missing' });

    await handleMute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve({ mutedRoleId: null })));

    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/config/i);
  });
});

describe('handleUnmute', () => {
  it('refuse si la cible n\'a pas de mute actif', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(remove).mockResolvedValue('no_active_mute');

    await handleUnmute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/actif/i);
  });

  it('appelle remove et confirme la levée', async () => {
    const { ctx } = makeCtx();
    const { interaction, calls } = makeInteraction();
    vi.mocked(remove).mockResolvedValue('role_removed');

    await handleUnmute(ctx, interaction, makeDeps(ctx), vi.fn(() => Promise.resolve(config)));

    expect(remove).toHaveBeenCalledTimes(1);
    expect((calls.at(-1)?.payload as { content: string }).content).toMatch(/levé/i);
  });
});
