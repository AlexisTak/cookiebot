// apps/bot/src/modules/automod/index.test.ts
import { Events, PermissionFlagsBits } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { validateModules } from '../../core/registry.js';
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

  it('expose 9 subcommands', () => {
    const subs = commandNamed('automod').data.options;
    expect(subs?.map((s) => s.name).sort()).toEqual([
      'bypass-role', 'disable-channel', 'enable-channel', 'mute', 'rule',
      'scam-add', 'scam-list', 'scam-remove', 'status',
    ]);
  });

  it('init est une fonction', () => {
    expect(typeof automod.init).toBe('function');
  });

  it('init enregistre 3 listeners Discord (messageCreate, messageUpdate, messageDelete)', async () => {
    const on = vi.fn();
    // `init` n'utilise que `ctx.client.on` ; les autres champs ne sont pas touchés
    // tant qu'aucun event ne se déclenche. On les fournit stub pour typer.
    const ctx = {
      client: { on },
      logger: { warn: vi.fn() },
      db: {},
      redis: {},
      config: { get: vi.fn(), set: vi.fn() },
    };

    await automod.init!(ctx as unknown as Parameters<NonNullable<typeof automod.init>>[0]);

    const registeredEvents: string[] = on.mock.calls.map(([event]) => String(event));
    expect(registeredEvents).toEqual(
      expect.arrayContaining([Events.MessageCreate, Events.MessageUpdate, Events.MessageDelete]),
    );
    expect(on).toHaveBeenCalledTimes(3);
  });
});
