import { describe, expect, it, vi } from 'vitest';
import type { GuildMember } from 'discord.js';
import type { ModLogsConfig, ModuleContext } from '@cookiebot/shared';
import { detectChange, events } from './events.js';

const GUILD_ID = '12345678901234567';

/** Construit un faux membre : seuls les champs lus par detectChange comptent. */
function member(opts: {
  nickname?: string | null;
  timeoutUntil?: number | null;
  roles?: { id: string; name: string }[];
}): GuildMember {
  const roles = opts.roles ?? [];
  return {
    nickname: opts.nickname ?? null,
    communicationDisabledUntilTimestamp: opts.timeoutUntil ?? null,
    roles: { cache: new Map(roles.map((r) => [r.id, r])) },
  } as unknown as GuildMember;
}

describe('detectChange', () => {
  it('ignore un changement non lié à la modération (aucun champ ne bouge)', () => {
    const m = member({ roles: [{ id: '1', name: 'Membre' }] });
    expect(detectChange(m, m)).toBeNull();
  });

  it('détecte un changement de surnom', () => {
    const before = member({ nickname: 'ancien' });
    const after = member({ nickname: 'nouveau' });
    expect(detectChange(before, after)).toEqual({ kind: 'nickname', roleNames: [] });
  });

  it('détecte un timeout appliqué', () => {
    const before = member({ timeoutUntil: null });
    const after = member({ timeoutUntil: 1_800_000_000_000 });
    expect(detectChange(before, after)).toEqual({ kind: 'timeout', roleNames: [] });
  });

  // Le bug corrigé en 33f2011 : ne renvoyer QUE les rôles ajoutés,
  // pas la totalité des rôles du membre.
  it('ne renvoie que les rôles ajoutés, pas tous les rôles', () => {
    const before = member({ roles: [{ id: '1', name: 'Membre' }] });
    const after = member({
      roles: [
        { id: '1', name: 'Membre' },
        { id: '2', name: 'Modérateur' },
      ],
    });
    expect(detectChange(before, after)).toEqual({
      kind: 'roles_added',
      roleNames: ['Modérateur'],
    });
  });

  it('ne renvoie que les rôles retirés, pas tous les rôles', () => {
    const before = member({
      roles: [
        { id: '1', name: 'Membre' },
        { id: '2', name: 'Modérateur' },
      ],
    });
    const after = member({ roles: [{ id: '1', name: 'Membre' }] });
    expect(detectChange(before, after)).toEqual({
      kind: 'roles_removed',
      roleNames: ['Modérateur'],
    });
  });

  it('priorise le timeout sur le surnom quand les deux changent', () => {
    const before = member({ nickname: 'a', timeoutUntil: null });
    const after = member({ nickname: 'b', timeoutUntil: 1_800_000_000_000 });
    expect(detectChange(before, after)?.kind).toBe('timeout');
  });
});

function makeCtx(logChannelId: string | null): {
  ctx: ModuleContext<ModLogsConfig>;
  send: ReturnType<typeof vi.fn>;
} {
  const send = vi.fn().mockResolvedValue(undefined);
  const channel = { isTextBased: () => true, send };
  const ctx = {
    client: { channels: { fetch: vi.fn().mockResolvedValue(channel) } },
    logger: { warn: vi.fn(), error: vi.fn() },
    config: { get: vi.fn().mockResolvedValue({ logChannelId }) },
  } as unknown as ModuleContext<ModLogsConfig>;
  return { ctx, send };
}

const handlerFor = (name: string): (typeof events)[number] => {
  const h = events.find((e) => e.event === name);
  if (h === undefined) throw new Error(`handler ${name} absent`);
  return h;
};

function message(overrides: Record<string, unknown> = {}): never {
  return {
    guildId: GUILD_ID,
    channelId: '999',
    id: 'msg1',
    author: { tag: 'user#1', id: '42', bot: false },
    content: 'bonjour',
    createdAt: new Date('2026-07-10T12:00:00Z'),
    ...overrides,
  } as never;
}

describe('handler messageDelete', () => {
  it('poste un embed quand un salon est configuré', async () => {
    const { ctx, send } = makeCtx('55555555555555555');
    await handlerFor('messageDelete').execute(ctx, message());
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("n'envoie rien quand logChannelId est null", async () => {
    const { ctx, send } = makeCtx(null);
    await handlerFor('messageDelete').execute(ctx, message());
    expect(send).not.toHaveBeenCalled();
  });

  it('ignore les messages de bot', async () => {
    const { ctx, send } = makeCtx('55555555555555555');
    await handlerFor('messageDelete').execute(
      ctx,
      message({ author: { tag: 'bot#1', id: '7', bot: true } }),
    );
    expect(send).not.toHaveBeenCalled();
  });
});

describe('handler messageUpdate', () => {
  // Discord émet messageUpdate quand il attache l'aperçu d'un lien.
  it('ignore un update dont le contenu est inchangé', async () => {
    const { ctx, send } = makeCtx('55555555555555555');
    await handlerFor('messageUpdate').execute(
      ctx,
      message({ content: 'https://exemple.fr' }),
      message({ content: 'https://exemple.fr' }),
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('loggue un update dont le contenu a réellement changé', async () => {
    const { ctx, send } = makeCtx('55555555555555555');
    await handlerFor('messageUpdate').execute(
      ctx,
      message({ content: 'avant' }),
      message({ content: 'après' }),
    );
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('loggue quand le contenu avant est inconnu (message partial)', async () => {
    const { ctx, send } = makeCtx('55555555555555555');
    await handlerFor('messageUpdate').execute(
      ctx,
      message({ content: null }),
      message({ content: 'après' }),
    );
    expect(send).toHaveBeenCalledTimes(1);
  });
});
