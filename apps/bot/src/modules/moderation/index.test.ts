import { PermissionFlagsBits } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { validateModules } from '../../core/registry.js';
import { moderationConfigSchema } from './config.js';
import moderation from './index.js';

vi.mock('./sweeper.js', () => ({
  createMuteSweeper: vi.fn(() => ({ start: vi.fn(), sweepOnce: vi.fn(() => Promise.resolve(0)) })),
}));

const { createMuteSweeper } = await import('./sweeper.js');

function commandNamed(name: string) {
  const command = moderation.commands?.find((c) => c.name === name);
  if (command === undefined) throw new Error(`commande ${name} absente`);
  return command;
}

describe('module moderation', () => {
  it('passe la validation du registre', () => {
    expect(validateModules([moderation])).toHaveLength(1);
  });

  it('expose warn, kick, ban, history, mute, unmute', () => {
    expect(moderation.commands?.map((c) => c.name).sort()).toEqual([
      'ban',
      'history',
      'kick',
      'mute',
      'unmute',
      'warn',
    ]);
  });

  // La config du module (rôle muet) est documentée en C2 — le test d'intégration
  // sur la valeur exacte vit dans le bloc `module moderation (C2)`.
  it('expose une config par défaut non vide', () => {
    expect(moderation.defaultConfig).toEqual({ mutedRoleId: null });
  });

  // Discord cache la commande aux non-habilités ET refuse l'appel côté serveur.
  it.each([
    ['warn', PermissionFlagsBits.ModerateMembers],
    ['kick', PermissionFlagsBits.KickMembers],
    ['ban', PermissionFlagsBits.BanMembers],
    ['history', PermissionFlagsBits.ModerateMembers],
  ])('%s exige la bonne permission par défaut', (name, permission) => {
    expect(commandNamed(name).data.default_member_permissions).toBe(permission.toString());
  });

  // Un log de modération sans motif ne vaut rien.
  it('reason est obligatoire sur warn, kick et ban', () => {
    for (const name of ['warn', 'kick', 'ban']) {
      const reason = commandNamed(name).data.options?.find((o) => o.name === 'reason');
      expect(reason?.required).toBe(true);
    }
  });

  it('history n’a pas d’option reason', () => {
    expect(commandNamed('history').data.options?.map((o) => o.name)).toEqual(['user']);
  });

  // Plafond de l'API Discord, déjà encodé dans createSanctionSchema.
  it('delete_days est borné 0..7 sur ban, et optionnel', () => {
    const option = commandNamed('ban').data.options?.find((o) => o.name === 'delete_days') as
      { min_value?: number; max_value?: number; required?: boolean } | undefined;
    expect(option?.min_value).toBe(0);
    expect(option?.max_value).toBe(7);
    expect(option?.required ?? false).toBe(false);
  });
});

describe('module moderation (C2)', () => {
  it('expose 6 commandes : warn, kick, ban, history, mute, unmute', () => {
    expect(moderation.commands?.map((c) => c.name).sort()).toEqual([
      'ban', 'history', 'kick', 'mute', 'unmute', 'warn',
    ]);
  });

  it.each([
    ['mute', PermissionFlagsBits.ModerateMembers],
    ['unmute', PermissionFlagsBits.ModerateMembers],
  ])('%s exige ModerateMembers par défaut', (name, permission) => {
    expect(commandNamed(name).data.default_member_permissions).toBe(permission.toString());
  });

  it('a une config { mutedRoleId } avec default null', () => {
    expect(moderationConfigSchema.parse(moderation.defaultConfig)).toEqual({ mutedRoleId: null });
  });

  it('la config par défaut passe le schema', () => {
    expect(() => moderationConfigSchema.parse(moderation.defaultConfig)).not.toThrow();
  });

  it('init démarre le sweeper', async () => {
    const ctx = { logger: { info: vi.fn() } } as never;
    await moderation.init?.(ctx);
    expect(createMuteSweeper).toHaveBeenCalled();
    const sweeper = vi.mocked(createMuteSweeper).mock.results[0]?.value as {
      start: ReturnType<typeof vi.fn>;
      sweepOnce: ReturnType<typeof vi.fn>;
    };
    expect(sweeper.start).toHaveBeenCalled();
    expect(sweeper.sweepOnce).toHaveBeenCalled();
  });
});
