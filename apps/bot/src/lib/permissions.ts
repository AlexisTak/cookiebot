import type { Guild, GuildMember } from 'discord.js';

/**
 * Motifs de refus d'une action de modération.
 *
 * Chaque valeur a un message destiné au modérateur. Aucun ne révèle une
 * information qu'il ne pouvait pas déjà voir dans son client Discord.
 */
export type ModerationRefusal =
  'self' | 'bot_self' | 'guild_owner' | 'bot_missing_perm' | 'bot_hierarchy' | 'mod_hierarchy';

export const REFUSAL_MESSAGES: Record<ModerationRefusal, string> = {
  self: 'Tu ne peux pas te sanctionner toi-même.',
  bot_self: 'Je ne peux pas me sanctionner moi-même.',
  guild_owner: 'Le propriétaire du serveur ne peut pas être sanctionné.',
  bot_missing_perm: "Je n'ai pas la permission Discord nécessaire pour cette action.",
  bot_hierarchy: 'Mon rôle le plus élevé est en dessous de celui de la cible.',
  mod_hierarchy: 'Ton rôle le plus élevé est en dessous de celui de la cible.',
};

/**
 * Lever plutôt que rendre un `Result` : le pipeline attrape en un seul `catch`.
 * Un `Result` obligerait chaque appelant à se souvenir de le tester, et un
 * oubli passerait le contrôle en silence. Avec l'exception, l'oubli remonte
 * jusqu'au routeur, qui loggue — un échec bruyant plutôt que muet.
 */
export class ModerationError extends Error {
  constructor(readonly refusal: ModerationRefusal) {
    super(refusal);
    this.name = 'ModerationError';
  }
}

export interface CanModerateArgs {
  guild: Guild;
  moderator: GuildMember;
  /** `null` = la cible n'est pas membre du serveur (hackban). */
  target: GuildMember | null;
  permission: bigint;
}

/**
 * Lève `ModerationError` si l'action est interdite. Ne rend rien.
 *
 * L'ordre des contrôles est significatif, et chacun est couvert par un test.
 */
export function assertCanModerate(args: CanModerateArgs): void {
  const { guild, moderator, target, permission } = args;
  const me = guild.members.me;

  if (target !== null && target.id === moderator.id) {
    throw new ModerationError('self');
  }
  if (target !== null && me !== null && target.id === me.id) {
    throw new ModerationError('bot_self');
  }

  // `me` peut être `null` si le cache du bot n'est pas peuplé. Sans certitude
  // sur ses propres permissions, le bot refuse d'agir.
  if (me === null || !me.permissions.has(permission)) {
    throw new ModerationError('bot_missing_perm');
  }

  // Cible absente : aucun rôle, donc aucune hiérarchie à comparer. C'est le
  // seul chemin où les contrôles suivants sont sautés, et il est explicite.
  if (target === null) return;

  // Le propriétaire n'a pas de rôle spécial : sa `roles.highest` peut être
  // @everyone. Le comparer par position le rendrait sanctionnable par
  // n'importe quel modérateur. D'où ce contrôle AVANT toute comparaison.
  if (target.id === guild.ownerId) {
    throw new ModerationError('guild_owner');
  }

  // `comparePositions` rend 0 quand les positions sont égales. Un `>= 0`
  // autoriserait à sanctionner un pair : la comparaison est strictement `> 0`.
  if (guild.roles.comparePositions(me.roles.highest, target.roles.highest) <= 0) {
    throw new ModerationError('bot_hierarchy');
  }

  // Le propriétaire échappe à la comparaison, pour la raison ci-dessus.
  if (moderator.id === guild.ownerId) return;

  if (guild.roles.comparePositions(moderator.roles.highest, target.roles.highest) <= 0) {
    throw new ModerationError('mod_hierarchy');
  }
}

/** Code d'erreur Discord « Unknown Member ». */
const UNKNOWN_MEMBER = 10_007;

/**
 * Résout la cible, ou `null` si elle n'est pas membre du serveur.
 *
 * On ne rattrape QUE `10007`. Un `.catch(() => null)` nu confondrait
 * « absent du serveur » et « Discord est en panne » : le bot bannirait par
 * identifiant sur une coupure réseau. Toute autre erreur remonte.
 */
export async function fetchTarget(guild: Guild, userId: string): Promise<GuildMember | null> {
  try {
    return await guild.members.fetch(userId);
  } catch (error) {
    if ((error as { code?: unknown }).code === UNKNOWN_MEMBER) return null;
    throw error;
  }
}
