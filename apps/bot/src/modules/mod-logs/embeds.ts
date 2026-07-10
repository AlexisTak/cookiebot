import { EmbedBuilder } from 'discord.js';
import type { Sanction } from '@cookiebot/shared';

/**
 * Builders d'embed pour le module `mod-logs`.
 *
 * Purs : aucune dépendance à un client Discord, à la DB ou à Redis.
 * Reçoivent des DTOs plats (jamais d'objets discord.js complets) pour rester
 * testables et découplés du cycle de vie des messages/membres.
 *
 * Politique : on ne loggue JAMAIS le contenu textuel d'un message, ni les
 * pièces jointes. Métadonnées uniquement (auteur, salon, longueur, dates).
 */

export interface MessageDeleteInput {
  authorTag: string;
  authorId: string;
  channelId: string;
  guildId: string;
  length: number;
  sentAt: Date;
}

export interface MessageUpdateInput {
  authorTag: string;
  authorId: string;
  channelId: string;
  guildId: string;
  messageId: string;
  lengthBefore: number;
  lengthAfter: number;
}

export interface MemberAddInput {
  userTag: string;
  userId: string;
  guildId: string;
  accountCreatedAt: Date;
}

export interface MemberRemoveInput {
  userTag: string;
  userId: string;
  guildId: string;
  joinedAt: Date | null;
  topRoles: { id: string; name: string }[];
}

export type MemberUpdateChangeKind = 'nickname' | 'roles_added' | 'roles_removed' | 'timeout';

export interface MemberUpdateInput {
  userTag: string;
  userId: string;
  guildId: string;
  changeKind: MemberUpdateChangeKind;
  before: string;
  after: string;
}

/**
 * Pas de `moderatorTag` : la `Sanction` porte déjà `moderatorId`, et un champ
 * que l'appelant ne peut pas remplir honnêtement finit rempli avec une
 * constante. L'embed mentionne le modérateur — Discord résout l'affichage,
 * sans appel API supplémentaire.
 */
export interface SanctionEmbedInput {
  sanction: Sanction;
}

const COLOR_RED = 0xed4245;
const COLOR_RED_DARK = 0x992d22;
const COLOR_ORANGE = 0xfaa61a;
const COLOR_GREEN = 0x57f287;
const COLOR_GRAY = 0x99aab5;
const COLOR_YELLOW = 0xfee75c;

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}j`;
}

/**
 * `channelId` est absent des embeds qui ne concernent pas un salon (membre,
 * sanction). Le segment est alors omis, et non rempli d'une sentinelle `'0'`
 * qui s'afficherait telle quelle dans le footer.
 */
function footerText(userId: string, channelId: string | null, guildId: string): string {
  return [userId, channelId, guildId].filter((s) => s !== null).join(' • ');
}

export function buildMessageDeleteEmbed(input: MessageDeleteInput): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle('Message supprimé')
    .setColor(COLOR_RED)
    .setDescription(`Auteur : **${input.authorTag}** • Salon : <#${input.channelId}>`)
    .addFields(
      { name: 'Longueur', value: `${input.length} caractères`, inline: true },
      {
        name: 'Envoyé le',
        value: `<t:${Math.floor(input.sentAt.getTime() / 1000)}:F>`,
        inline: true,
      },
    )
    .setFooter({ text: footerText(input.authorId, input.channelId, input.guildId) })
    .setTimestamp(new Date());
}

export function buildMessageUpdateEmbed(input: MessageUpdateInput): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle('Message modifié')
    .setColor(COLOR_ORANGE)
    .setDescription(
      `Auteur : **${input.authorTag}** • Salon : <#${input.channelId}> • [Aller au message](https://discord.com/channels/${input.guildId}/${input.channelId}/${input.messageId})`,
    )
    .addFields(
      { name: 'Longueur avant', value: `${input.lengthBefore} caractères`, inline: true },
      { name: 'Longueur après', value: `${input.lengthAfter} caractères`, inline: true },
    )
    .setFooter({ text: footerText(input.authorId, input.channelId, input.guildId) })
    .setTimestamp(new Date());
}

export function buildMemberAddEmbed(input: MemberAddInput): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle('Membre arrivé')
    .setColor(COLOR_GREEN)
    .setDescription(`**${input.userTag}** a rejoint le serveur.`)
    .addFields({
      name: 'Compte créé le',
      value: `<t:${Math.floor(input.accountCreatedAt.getTime() / 1000)}:F>`,
      inline: false,
    })
    .setFooter({ text: footerText(input.userId, null, input.guildId) })
    .setTimestamp(new Date());
}

export function buildMemberRemoveEmbed(input: MemberRemoveInput): EmbedBuilder {
  const fields: { name: string; value: string; inline?: boolean }[] = [];
  if (input.joinedAt !== null) {
    fields.push({
      name: 'Avait rejoint le',
      value: `<t:${Math.floor(input.joinedAt.getTime() / 1000)}:F>`,
      inline: false,
    });
  }
  if (input.topRoles.length > 0) {
    fields.push({
      name: 'Rôles au départ',
      value: input.topRoles.map((r) => `<@&${r.id}>`).join(', '),
      inline: false,
    });
  }
  return new EmbedBuilder()
    .setTitle('Membre parti')
    .setColor(COLOR_GRAY)
    .setDescription(`**${input.userTag}** a quitté le serveur.`)
    .addFields(fields)
    .setFooter({ text: footerText(input.userId, null, input.guildId) })
    .setTimestamp(new Date());
}

export function buildMemberUpdateEmbed(input: MemberUpdateInput): EmbedBuilder {
  const kindLabel: Record<MemberUpdateChangeKind, string> = {
    nickname: 'Surnom',
    roles_added: 'Rôles ajoutés',
    roles_removed: 'Rôles retirés',
    timeout: 'Timeout',
  };
  return new EmbedBuilder()
    .setTitle('Membre modifié')
    .setColor(COLOR_YELLOW)
    .setDescription(`**${input.userTag}** — ${kindLabel[input.changeKind]}.`)
    .addFields(
      { name: 'Avant', value: input.before || '∅', inline: true },
      { name: 'Après', value: input.after || '∅', inline: true },
    )
    .setFooter({ text: footerText(input.userId, null, input.guildId) })
    .setTimestamp(new Date());
}

export function buildSanctionEmbed(input: SanctionEmbedInput): EmbedBuilder {
  const s = input.sanction;
  const baseFooter = footerText(s.userId, null, s.guildId);

  switch (s.type) {
    case 'warn':
      return new EmbedBuilder()
        .setTitle('Sanction : avertissement')
        .setColor(COLOR_YELLOW)
        .setDescription(`<@${s.moderatorId}> a averti <@${s.userId}>.`)
        .addFields(
          { name: 'Modérateur', value: `<@${s.moderatorId}>`, inline: true },
          { name: 'Raison', value: s.reason },
        )
        .setFooter({ text: baseFooter })
        .setTimestamp(s.createdAt);

    case 'mute':
      return new EmbedBuilder()
        .setTitle('Sanction : mute')
        .setColor(COLOR_ORANGE)
        .setDescription(`<@${s.moderatorId}> a mute <@${s.userId}>.`)
        .addFields(
          { name: 'Modérateur', value: `<@${s.moderatorId}>`, inline: true },
          { name: 'Raison', value: s.reason },
          {
            name: 'Durée',
            value: s.durationSeconds !== null ? formatDuration(s.durationSeconds) : '?',
            inline: true,
          },
          {
            name: 'Expire le',
            value:
              s.expiresAt !== null
                ? `<t:${Math.floor(s.expiresAt.getTime() / 1000)}:F>`
                : '∅',
            inline: true,
          },
        )
        .setFooter({ text: baseFooter })
        .setTimestamp(s.createdAt);

    case 'kick':
      return new EmbedBuilder()
        .setTitle('Sanction : expulsion')
        .setColor(COLOR_RED)
        .setDescription(`<@${s.moderatorId}> a expulsé <@${s.userId}>.`)
        .addFields(
          { name: 'Modérateur', value: `<@${s.moderatorId}>`, inline: true },
          { name: 'Raison', value: s.reason },
        )
        .setFooter({ text: baseFooter })
        .setTimestamp(s.createdAt);

    case 'ban':
      return new EmbedBuilder()
        .setTitle('Sanction : bannissement')
        .setColor(COLOR_RED_DARK)
        .setDescription(`<@${s.moderatorId}> a banni <@${s.userId}>.`)
        .addFields(
          { name: 'Modérateur', value: `<@${s.moderatorId}>`, inline: true },
          { name: 'Raison', value: s.reason },
          {
            name: 'Suppression',
            value:
              s.deleteMessageDays !== null ? `${s.deleteMessageDays} jours` : 'aucune',
            inline: true,
          },
        )
        .setFooter({ text: baseFooter })
        .setTimestamp(s.createdAt);
  }
}
