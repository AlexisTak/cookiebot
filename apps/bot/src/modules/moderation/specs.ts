import { PermissionFlagsBits, type Guild } from 'discord.js';

/**
 * Les types de sanction sans état.
 *
 * `mute` en est volontairement exclu : il faut le défaire plus tard, donc
 * survivre à un redémarrage. C'est le sous-projet C2, avec son propre spec.
 */
export type StatelessSanctionType = 'warn' | 'kick' | 'ban';

export interface SanctionOptions {
  deleteMessageDays?: number;
}

/**
 * Le verbe d'action d'une commande de modération, et rien d'autre.
 *
 * `apply` ne reçoit ni `ctx` ni `interaction`. Une commande ne peut donc ni
 * répondre à l'interaction, ni écrire en base depuis son verbe d'action : le
 * pipeline garde le monopole de la séquence. La restriction de signature
 * transforme une convention en garantie — l'écart devient inexprimable, et
 * c'est le compilateur qui refuse, pas une revue de code.
 */
export interface SanctionSpec {
  type: StatelessSanctionType;
  permission: bigint;
  /** `false` pour /ban : un hackban vise un identifiant, pas un membre présent. */
  requiresPresentMember: boolean;
  /** Applique l'effet Discord. Ne persiste rien, ne répond rien. */
  apply(guild: Guild, userId: string, reason: string, opts: SanctionOptions): Promise<void>;
}

const SECONDS_PER_DAY = 86_400;

export const warnSpec: SanctionSpec = {
  type: 'warn',
  permission: PermissionFlagsBits.ModerateMembers,
  requiresPresentMember: true,
  // L'avertissement EST l'enregistrement : aucun effet Discord à appliquer.
  apply: () => Promise.resolve(),
};

export const kickSpec: SanctionSpec = {
  type: 'kick',
  permission: PermissionFlagsBits.KickMembers,
  requiresPresentMember: true,
  async apply(guild, userId, reason) {
    const member = await guild.members.fetch(userId);
    await member.kick(reason);
  },
};

export const banSpec: SanctionSpec = {
  type: 'ban',
  permission: PermissionFlagsBits.BanMembers,
  // Hackban : bannir par identifiant quelqu'un qui n'est pas (ou plus) là.
  requiresPresentMember: false,
  async apply(guild, userId, reason, opts) {
    // L'API attend des secondes ; l'option utilisateur est en jours (0 à 7).
    await guild.bans.create(userId, {
      reason,
      deleteMessageSeconds: (opts.deleteMessageDays ?? 0) * SECONDS_PER_DAY,
    });
  },
};
