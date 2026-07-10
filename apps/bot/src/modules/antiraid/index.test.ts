// apps/bot/src/modules/antiraid/index.test.ts
import { describe, expect, it } from 'vitest';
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
});
