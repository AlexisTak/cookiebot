// apps/bot/src/modules/automod/index.test.ts
import { PermissionFlagsBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { validateModules } from '../../core/registry.js';
import { automodConfigSchema, automodDefaultConfig } from './config.js';
import automod from './index.js';

function commandNamed(name: string) {
  const command = automod.commands?.find((c) => c.name === name);
  if (command === undefined) throw new Error(`commande ${name} absente`);
  return command;
}

describe('module automod', () => {
  it('passe la validation du registre', () => {
    expect(validateModules([automod])).toHaveLength(1);
  });

  it('expose 1 commande : automod', () => {
    expect(automod.commands?.map((c) => c.name)).toEqual(['automod']);
  });

  it('la commande /automod exige ManageGuild par défaut', () => {
    expect(commandNamed('automod').data.default_member_permissions).toBe(PermissionFlagsBits.ManageGuild.toString());
  });

  it('expose 6 subcommands', () => {
    const subs = commandNamed('automod').data.options;
    expect(subs?.map((s) => s.name).sort()).toEqual(['bypass-role', 'disable-channel', 'enable-channel', 'mute', 'rule', 'status']);
  });

  it('expose le defaultConfig qui passe le schema', () => {
    expect(() => automodConfigSchema.parse(automodDefaultConfig)).not.toThrow();
  });

  it('init est une fonction', () => {
    expect(typeof automod.init).toBe('function');
  });
});
