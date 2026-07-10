import { PermissionFlagsBits } from 'discord.js';
import type { ChatInputCommandInteraction } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { antiraidConfigSchema } from '../config.js';
import { antiraidCommand } from './antiraid.js';

vi.mock('../actions.js', () => ({ unlockGuild: vi.fn().mockResolvedValue(undefined) }));

function makeCtx() {
  return {
    config: {
      get: vi.fn().mockResolvedValue(antiraidConfigSchema.parse({})),
      set: vi.fn().mockResolvedValue(undefined),
    },
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
    redis: {},
    db: {},
    client: {},
  } as never;
}

function makeInteraction(
  sub: string,
  options: Record<string, unknown> = {},
): ChatInputCommandInteraction {
  return {
    guildId: '123456789012345678',
    guild: { id: '123456789012345678', name: 'Test' },
    options: {
      getSubcommand: () => sub,
      getChannel: (n: string) => options[n] ?? null,
      getInteger: (n: string) => (options[n] as number | undefined) ?? null,
    },
    reply: vi.fn().mockResolvedValue(undefined),
  } as unknown as ChatInputCommandInteraction;
}

describe('antiraidCommand', () => {
  it('exige ManageGuild par défaut', () => {
    expect(antiraidCommand.data.default_member_permissions).toBe(
      PermissionFlagsBits.ManageGuild.toString(),
    );
  });

  it('expose 4 subcommands', () => {
    expect(antiraidCommand.data.options?.map((o) => o.name).sort()).toEqual([
      'set-channel',
      'set-thresholds',
      'status',
      'unlock',
    ]);
  });

  it('status affiche la config', async () => {
    const interaction = makeInteraction('status');
    await antiraidCommand.execute(makeCtx(), interaction);
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('10') }),
    );
  });

  it('set-channel enregistre le salon', async () => {
    const ctx = makeCtx();
    const interaction = makeInteraction('set-channel', { channel: { id: '999888777666555444' } });
    await antiraidCommand.execute(ctx, interaction);
    expect(
      (ctx as unknown as { config: { set: ReturnType<typeof vi.fn> } }).config.set,
    ).toHaveBeenCalledWith('123456789012345678', { alertChannelId: '999888777666555444' });
  });

  it('set-thresholds refuse un seuil de joins < 2', async () => {
    const ctx = makeCtx();
    const interaction = makeInteraction('set-thresholds', { joins: 1, window: 30 });
    await antiraidCommand.execute(ctx, interaction);
    expect(interaction.reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('au moins 2') }),
    );
    expect(
      (ctx as unknown as { config: { set: ReturnType<typeof vi.fn> } }).config.set,
    ).not.toHaveBeenCalled();
  });

  it("unlock lève le lockdown sans dépendre d'une alerte", async () => {
    const interaction = makeInteraction('unlock');
    await antiraidCommand.execute(makeCtx(), interaction);
    const { unlockGuild } = await import('../actions.js');
    expect(unlockGuild).toHaveBeenCalled();
  });
});
