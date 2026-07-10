import { PermissionFlagsBits } from 'discord.js';
import type { ButtonInteraction } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { antiraidConfigSchema } from './config.js';
import { handleAntiraidButton } from './handlers.js';

vi.mock('./actions.js', () => ({
  lockdownGuild: vi.fn().mockResolvedValue(undefined),
  unlockGuild: vi.fn().mockResolvedValue(undefined),
  kickBatch: vi.fn().mockResolvedValue({ succeeded: ['u1'], skipped: [] }),
  banBatch: vi.fn().mockResolvedValue({ succeeded: ['u1'], skipped: [{ userId: 'u2', refusal: 'bot_hierarchy' }] }),
}));

const alertRecord = {
  guildId: '123456789012345678',
  userIds: ['u1', 'u2', 'u3'],
  youngUserIds: ['u1', 'u2'],
  detectedAt: 1_700_000_000_000,
};

function makeCtx(alert: unknown = alertRecord) {
  return {
    config: { get: vi.fn().mockResolvedValue(antiraidConfigSchema.parse({})) },
    redis: {
      get: vi.fn().mockResolvedValue(alert === null ? null : JSON.stringify(alert)),
      publish: vi.fn().mockResolvedValue(1),
    },
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
    db: { guild: { upsert: vi.fn() } },
    client: {},
  } as never;
}

function makeInteraction(customId: string, permission: bigint | null): ButtonInteraction {
  return {
    customId,
    guildId: '123456789012345678',
    guild: { id: '123456789012345678', name: 'Test' },
    user: { id: 'mod-1' },
    member: { id: 'mod-1' },
    memberPermissions: { has: (p: bigint) => permission !== null && p === permission },
    reply: vi.fn().mockResolvedValue(undefined),
    deferReply: vi.fn().mockResolvedValue(undefined),
    editReply: vi.fn().mockResolvedValue(undefined),
    update: vi.fn().mockResolvedValue(undefined),
    isButton: () => true,
  } as unknown as ButtonInteraction;
}

describe('handleAntiraidButton', () => {
  it('ignore un customId étranger', async () => {
    const interaction = makeInteraction('autre:module:abc', PermissionFlagsBits.BanMembers);
    await handleAntiraidButton(makeCtx(), interaction);
    expect(interaction.reply).not.toHaveBeenCalled();
  });

  it('REFUSE un cliqueur sans la permission requise', async () => {
    // setDefaultMemberPermissions ne protège pas les boutons : sans ce garde,
    // n'importe quel membre pourrait bannir le lot.
    const interaction = makeInteraction('antiraid:ban:abc', null);
    await handleAntiraidButton(makeCtx(), interaction);
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('permission') }),
    );
    const { banBatch } = await import('./actions.js');
    expect(banBatch).not.toHaveBeenCalled();
  });

  it('refuse d\'agir si l\'alerte a expiré', async () => {
    const interaction = makeInteraction('antiraid:ban:abc', PermissionFlagsBits.BanMembers);
    await handleAntiraidButton(makeCtx(null), interaction);
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('plus actionnable') }),
    );
  });

  it('demande confirmation au premier clic sur ban', async () => {
    const interaction = makeInteraction('antiraid:ban:abc', PermissionFlagsBits.BanMembers);
    await handleAntiraidButton(makeCtx(), interaction);
    expect(interaction.update).toHaveBeenCalled();
    const { banBatch } = await import('./actions.js');
    expect(banBatch).not.toHaveBeenCalled();
  });

  it('exécute le ban au clic confirmé, sur youngUserIds et PAS sur userIds', async () => {
    const interaction = makeInteraction('antiraid:ban:confirm:abc', PermissionFlagsBits.BanMembers);
    await handleAntiraidButton(makeCtx(), interaction);
    const { banBatch } = await import('./actions.js');
    expect(banBatch).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ['u1', 'u2'] }),
    );
    expect(interaction.deferReply).toHaveBeenCalled();
  });

  it('rend compte des cibles sautées', async () => {
    const interaction = makeInteraction('antiraid:ban:confirm:abc', PermissionFlagsBits.BanMembers);
    await handleAntiraidButton(makeCtx(), interaction);
    expect(interaction.editReply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('1 ignorée') }),
    );
  });

  it('lockdown exige ManageGuild', async () => {
    const interaction = makeInteraction('antiraid:lockdown:abc', PermissionFlagsBits.ManageGuild);
    await handleAntiraidButton(makeCtx(), interaction);
    const { lockdownGuild } = await import('./actions.js');
    expect(lockdownGuild).toHaveBeenCalled();
  });

  it('publie une trace de résolution', async () => {
    const ctx = makeCtx();
    const interaction = makeInteraction('antiraid:ignored:abc', PermissionFlagsBits.ManageMessages);
    await handleAntiraidButton(ctx, interaction);
    expect((ctx as unknown as { redis: { publish: ReturnType<typeof vi.fn> } }).redis.publish)
      .toHaveBeenCalledWith('cookiebot:antiraid:resolved', expect.stringContaining('ignored'));
  });
});
