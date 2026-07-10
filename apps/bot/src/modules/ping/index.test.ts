import { describe, expect, it, vi } from 'vitest';
import { validateModules } from '../../core/registry.js';
import ping from './index.js';

describe('module ping', () => {
  it('passe la validation du registre', () => {
    expect(validateModules([ping])).toHaveLength(1);
  });

  it('defaultConfig valide son propre schéma', () => {
    expect(ping.configSchema.safeParse(ping.defaultConfig).success).toBe(true);
  });

  it('répond avec le message configuré', async () => {
    const reply = vi.fn().mockResolvedValue(undefined);
    const ctx = {
      config: { get: vi.fn().mockResolvedValue({ message: 'Pong maison !' }) },
      logger: { debug: vi.fn() },
    };

    await ping.commands![0]!.execute(
      ctx as never,
      {
        guildId: 'g1',
        reply,
      } as never,
    );

    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ content: 'Pong maison !' }));
  });

  it('refuse de répondre hors serveur', async () => {
    const reply = vi.fn().mockResolvedValue(undefined);
    const ctx = { config: { get: vi.fn() }, logger: { debug: vi.fn() } };

    await ping.commands![0]!.execute(ctx as never, { guildId: null, reply } as never);

    expect(ctx.config.get).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('serveur') }),
    );
  });
});
