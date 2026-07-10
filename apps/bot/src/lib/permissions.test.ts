import { PermissionFlagsBits } from 'discord.js';
import type { Guild, GuildMember } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { REFUSAL_MESSAGES, ModerationError, assertCanModerate } from './permissions.js';

const BOT_ID = '100000000000000000';
const OWNER_ID = '200000000000000000';
const MOD_ID = '300000000000000000';
const TARGET_ID = '400000000000000000';

/** Un GuildMember minimal. `position` alimente `comparePositions`. */
function member(id: string, position: number, hasPerm = true): GuildMember {
  return {
    id,
    roles: { highest: { id: `role_${id}`, position } },
    permissions: { has: () => hasPerm },
  } as unknown as GuildMember;
}

function guild(opts: { me: GuildMember | null; ownerId?: string }): Guild {
  return {
    id: '900000000000000000',
    ownerId: opts.ownerId ?? OWNER_ID,
    members: { me: opts.me },
    // discord.js rend la différence des positions, donc 0 si elles sont égales.
    roles: {
      comparePositions: (a: { position: number }, b: { position: number }) =>
        a.position - b.position,
    },
  } as unknown as Guild;
}

const perm = PermissionFlagsBits.BanMembers;

/** Rend le refus levé, ou échoue si l'action a été autorisée. */
function refusalOf(fn: () => void): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof ModerationError) return error.refusal;
    throw error;
  }
  throw new Error('assertCanModerate a autorisé alors qu’un refus était attendu');
}

describe('assertCanModerate', () => {
  it('autorise le chemin nominal', () => {
    expect(() =>
      assertCanModerate({
        guild: guild({ me: member(BOT_ID, 10) }),
        moderator: member(MOD_ID, 8),
        target: member(TARGET_ID, 5),
        permission: perm,
      }),
    ).not.toThrow();
  });

  it('refuse « self » : le modérateur se vise lui-même', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 8),
          target: member(MOD_ID, 8),
          permission: perm,
        }),
      ),
    ).toBe('self');
  });

  it('refuse « bot_self » : la cible est le bot', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 8),
          target: member(BOT_ID, 10),
          permission: perm,
        }),
      ),
    ).toBe('bot_self');
  });

  it('refuse « guild_owner » : le propriétaire est intouchable', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 8),
          target: member(OWNER_ID, 1),
          permission: perm,
        }),
      ),
    ).toBe('guild_owner');
  });

  // Le propriétaire n'a pas de rôle spécial : sa roles.highest peut être
  // @everyone (position 0). Le comparer par position le rendrait bannissable.
  it('refuse le propriétaire même avec roles.highest = @everyone', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 8),
          target: member(OWNER_ID, 0),
          permission: perm,
        }),
      ),
    ).toBe('guild_owner');
  });

  it('refuse « bot_missing_perm » quand le bot n’a pas la permission', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10, false) }),
          moderator: member(MOD_ID, 8),
          target: member(TARGET_ID, 5),
          permission: perm,
        }),
      ),
    ).toBe('bot_missing_perm');
  });

  // Sans certitude sur ses propres permissions, le bot refuse d'agir.
  it('refuse « bot_missing_perm » quand guild.members.me est null', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: null }),
          moderator: member(MOD_ID, 8),
          target: member(TARGET_ID, 5),
          permission: perm,
        }),
      ),
    ).toBe('bot_missing_perm');
  });

  it('refuse « bot_hierarchy » quand la cible est au-dessus du bot', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 3) }),
          moderator: member(MOD_ID, 8),
          target: member(TARGET_ID, 5),
          permission: perm,
        }),
      ),
    ).toBe('bot_hierarchy');
  });

  it('refuse « mod_hierarchy » quand la cible est au-dessus du modérateur', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 4),
          target: member(TARGET_ID, 6),
          permission: perm,
        }),
      ),
    ).toBe('mod_hierarchy');
  });

  // comparePositions rend 0 à position égale : un `>= 0` laisserait un
  // modérateur sanctionner un pair. La frontière est strictement `> 0`.
  it('refuse un pair à position égale (frontière > 0, pas >= 0)', () => {
    expect(
      refusalOf(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 5),
          target: member(TARGET_ID, 5),
          permission: perm,
        }),
      ),
    ).toBe('mod_hierarchy');
  });

  it('autorise le propriétaire à sanctionner un rôle plus élevé que le sien', () => {
    expect(() =>
      assertCanModerate({
        guild: guild({ me: member(BOT_ID, 10) }),
        moderator: member(OWNER_ID, 0),
        target: member(TARGET_ID, 5),
        permission: perm,
      }),
    ).not.toThrow();
  });

  describe('cible absente (hackban)', () => {
    it('autorise : aucune hiérarchie à comparer', () => {
      expect(() =>
        assertCanModerate({
          guild: guild({ me: member(BOT_ID, 10) }),
          moderator: member(MOD_ID, 8),
          target: null,
          permission: perm,
        }),
      ).not.toThrow();
    });

    // La cible absente saute la hiérarchie, pas les permissions du bot.
    it('refuse quand même si le bot n’a pas la permission', () => {
      expect(
        refusalOf(() =>
          assertCanModerate({
            guild: guild({ me: member(BOT_ID, 10, false) }),
            moderator: member(MOD_ID, 8),
            target: null,
            permission: perm,
          }),
        ),
      ).toBe('bot_missing_perm');
    });
  });

  it('a un message en français pour chaque refus', () => {
    const refusals = [
      'self',
      'bot_self',
      'guild_owner',
      'bot_missing_perm',
      'bot_hierarchy',
      'mod_hierarchy',
    ] as const;
    for (const refusal of refusals) {
      expect(REFUSAL_MESSAGES[refusal].length).toBeGreaterThan(0);
    }
  });
});
