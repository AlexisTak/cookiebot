// apps/bot/src/modules/antiraid/index.test.ts
import { describe, expect, it, vi } from 'vitest';
import { validateModules } from '../../core/registry.js';
import antiraid from './index.js';

describe('module antiraid', () => {
  it('passe la validation du registre', () => {
    expect(validateModules([antiraid])).toHaveLength(1);
  });

  it('expose la commande antiraid', () => {
    expect(antiraid.commands?.map((c) => c.name)).toEqual(['antiraid']);
  });

  it('écoute guildMemberAdd et interactionCreate', () => {
    expect(antiraid.events?.map((e) => e.event).sort()).toEqual(['guildMemberAdd', 'interactionCreate']);
  });

  it("n'a pas d'init : tout passe par les events", () => {
    expect(antiraid.init).toBeUndefined();
  });

  it('un join de bot est ignoré sans toucher Redis (spec §12)', async () => {
    const ctx = {
      config: { get: vi.fn() },
      redis: { multi: vi.fn() },
      client: {},
      logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
    };
    const member = { user: { bot: true }, guild: { id: '123456789012345678' } };
    await antiraid.events!.find((e) => e.event === 'guildMemberAdd')!.execute(ctx as never, member as never);
    expect(ctx.redis.multi).not.toHaveBeenCalled();
    expect(ctx.config.get).not.toHaveBeenCalled();
  });
});
