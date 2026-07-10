import { PermissionFlagsBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { validateModules } from '../../core/registry.js';
import moderation from './index.js';

function commandNamed(name: string) {
  const command = moderation.commands?.find((c) => c.name === name);
  if (command === undefined) throw new Error(`commande ${name} absente`);
  return command;
}

describe('module moderation', () => {
  it('passe la validation du registre', () => {
    expect(validateModules([moderation])).toHaveLength(1);
  });

  it('expose warn, kick, ban, history', () => {
    expect(moderation.commands?.map((c) => c.name).sort()).toEqual([
      'ban',
      'history',
      'kick',
      'warn',
    ]);
  });

  // Les permissions viennent de Discord ; le salon de logs appartient à
  // mod-logs. Un module ne lit jamais la config d'un autre.
  it('n’a aucune config', () => {
    expect(moderation.defaultConfig).toEqual({});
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
