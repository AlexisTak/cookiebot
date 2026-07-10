import type { AnyRoutableEventHandler, ModLogsConfig, ModuleContext } from '@cookiebot/shared';
import type {
  Message,
  PartialMessage,
  GuildMember,
  PartialGuildMember,
} from 'discord.js';
import {
  buildMessageDeleteEmbed,
  buildMessageUpdateEmbed,
  buildMemberAddEmbed,
  buildMemberRemoveEmbed,
  buildMemberUpdateEmbed,
  type MemberUpdateChangeKind,
} from './embeds.js';

const TOP_ROLES_LIMIT = 5;

/**
 * Renvoie le salon de log configuré, ou `null` si l'envoi est désactivé.
 *
 * Helper partagé par les 5 handlers : factorise le check et le fetch du
 * salon. En cas d'erreur de fetch, log et retourne null (le handler est
 * déjà court-circuité silencieusement).
 */
async function getLogChannel(
  ctx: ModuleContext<ModLogsConfig>,
  guildId: string,
): Promise<{ id: string } | null> {
  const config = await ctx.config.get(guildId);
  if (config.logChannelId === null) return null;
  return { id: config.logChannelId };
}

async function sendToLogChannel(
  ctx: ModuleContext<ModLogsConfig>,
  channelId: string,
  embed: ReturnType<typeof buildMessageDeleteEmbed>,
): Promise<void> {
  try {
    const channel = await ctx.client.channels.fetch(channelId);
    if (channel === null || !channel.isTextBased()) {
      ctx.logger.warn({ channelId }, 'Salon de logs introuvable ou non textuel');
      return;
    }
    // `channel.isTextBased()` est vrai pour des unions qui incluent
    // `PartialGroupDMChannel` (sans `.send`). On filtre à l'exécution.
    if (typeof (channel as { send?: unknown }).send !== 'function') {
      ctx.logger.warn({ channelId }, 'Salon de logs non envoyable');
      return;
    }
    await (channel as { send: (options: { embeds: typeof embed[] }) => Promise<unknown> }).send({
      embeds: [embed],
    });
  } catch (error) {
    ctx.logger.error({ error, channelId }, "Échec de l'envoi de l'embed de log");
  }
}

export const events: AnyRoutableEventHandler<ModLogsConfig>[] = [
  {
    event: 'messageDelete',
    async execute(ctx, message: Message | PartialMessage) {
      if (!('guildId' in message) || message.guildId === null) return;
      if (message.author === null || message.author.bot === true) return;
      const ch = await getLogChannel(ctx, message.guildId);
      if (ch === null) return;
      await sendToLogChannel(
        ctx,
        ch.id,
        buildMessageDeleteEmbed({
          authorTag: message.author.tag,
          authorId: message.author.id,
          channelId: message.channelId,
          guildId: message.guildId,
          length: message.content?.length ?? 0,
          sentAt: message.createdAt,
        }),
      );
    },
  },
  {
    event: 'messageUpdate',
    async execute(ctx, before: Message | PartialMessage, after: Message | PartialMessage) {
      if (!('guildId' in after) || after.guildId === null) return;
      if (after.author === null || after.author.bot === true) return;

      // Discord émet un `messageUpdate` quand il résout lui-même l'aperçu d'un
      // lien, sans qu'un humain ait édité quoi que ce soit. Sans ce garde, tout
      // message contenant une URL produit un embed « Message modifié » et noie
      // le salon de logs. On compare le contenu : `null` (partial, hors cache)
      // ne prouve pas l'égalité, on loggue alors par prudence.
      if (
        before.content !== null &&
        after.content !== null &&
        before.content === after.content
      ) {
        return;
      }

      const ch = await getLogChannel(ctx, after.guildId);
      if (ch === null) return;
      await sendToLogChannel(
        ctx,
        ch.id,
        buildMessageUpdateEmbed({
          authorTag: after.author.tag,
          authorId: after.author.id,
          channelId: after.channelId,
          guildId: after.guildId,
          messageId: after.id,
          lengthBefore: before.content?.length ?? 0,
          lengthAfter: after.content?.length ?? 0,
        }),
      );
    },
  },
  {
    event: 'guildMemberAdd',
    async execute(ctx, member: GuildMember) {
      const ch = await getLogChannel(ctx, member.guild.id);
      if (ch === null) return;
      await sendToLogChannel(
        ctx,
        ch.id,
        buildMemberAddEmbed({
          userTag: member.user.tag,
          userId: member.user.id,
          guildId: member.guild.id,
          accountCreatedAt: member.user.createdAt,
        }),
      );
    },
  },
  {
    event: 'guildMemberRemove',
    async execute(ctx, member: GuildMember | PartialGuildMember) {
      if (!('guild' in member) || member.guild === null) return;
      const ch = await getLogChannel(ctx, member.guild.id);
      if (ch === null) return;
      const topRoles = member.roles?.cache
        .filter((r) => r.id !== member.guild.id)
        .sort((a, b) => b.position - a.position)
        .first(TOP_ROLES_LIMIT);
      await sendToLogChannel(
        ctx,
        ch.id,
        buildMemberRemoveEmbed({
          userTag: member.user?.tag ?? 'Utilisateur inconnu',
          userId: member.user?.id ?? '0',
          guildId: member.guild.id,
          joinedAt: member.joinedAt,
          topRoles:
            topRoles?.map((r) => ({ id: r.id, name: r.name })) ?? [],
        }),
      );
    },
  },
  {
    event: 'guildMemberUpdate',
    async execute(
      ctx,
      before: GuildMember | PartialGuildMember,
      after: GuildMember | PartialGuildMember,
    ) {
      if (!('guild' in after) || after.guild === null) return;
      if (after.user === null) return;

      const change = detectChange(before, after);
      if (change === null) return; // Changement non lié à la modération, ignoré.
      const { kind: changeKind, roleNames } = change;

      const ch = await getLogChannel(ctx, after.guild.id);
      if (ch === null) return;
      await sendToLogChannel(
        ctx,
        ch.id,
        buildMemberUpdateEmbed({
          userTag: after.user.tag,
          userId: after.user.id,
          guildId: after.guild.id,
          changeKind,
          before: formatBefore(changeKind, before, roleNames),
          after: formatAfter(changeKind, after, roleNames),
        }),
      );
    },
  },
];

/**
 * Résultat de la détection : le type de changement, plus les noms des rôles
 * effectivement ajoutés ou retirés (vide pour `nickname` / `timeout`).
 *
 * Ces noms remontent du diff de caches calculé ici même : les `formatBefore` /
 * `formatAfter` ne peuvent pas les redériver depuis un seul des deux membres.
 */
export interface MemberUpdateChange {
  kind: MemberUpdateChangeKind;
  roleNames: string[];
}

/**
 * Détecte le changement de modération porté par un `guildMemberUpdate`.
 *
 * Renvoie `null` pour tout ce qui n'intéresse pas la modération (boost,
 * avatar de guilde, bannière) : ces events sont ignorés, pas logués.
 *
 * **Limite connue** : un seul changement est renvoyé, dans l'ordre
 * timeout > surnom > rôles. Un event qui modifie surnom ET rôles à la fois
 * (édition en masse via l'API) ne loggue que le surnom. Discord émet le plus
 * souvent des events séparés, donc le cas est rare ; il est accepté plutôt
 * que de produire plusieurs embeds pour un seul event.
 */
export function detectChange(
  before: GuildMember | PartialGuildMember,
  after: GuildMember | PartialGuildMember,
): MemberUpdateChange | null {
  if ('communicationDisabledUntilTimestamp' in before && 'communicationDisabledUntilTimestamp' in after) {
    const beforeUntil = before.communicationDisabledUntilTimestamp;
    const afterUntil = after.communicationDisabledUntilTimestamp;
    if (beforeUntil !== afterUntil) return { kind: 'timeout', roleNames: [] };
  }
  if ('nickname' in before && 'nickname' in after && before.nickname !== after.nickname) {
    return { kind: 'nickname', roleNames: [] };
  }
  if (before.roles?.cache !== undefined && after.roles?.cache !== undefined) {
    const beforeIds = new Set(before.roles.cache.keys());
    const afterIds = new Set(after.roles.cache.keys());
    const added = [...after.roles.cache.values()].filter((r) => !beforeIds.has(r.id));
    const removed = [...before.roles.cache.values()].filter((r) => !afterIds.has(r.id));
    if (added.length > 0) return { kind: 'roles_added', roleNames: added.map((r) => r.name) };
    if (removed.length > 0) return { kind: 'roles_removed', roleNames: removed.map((r) => r.name) };
  }
  return null;
}

function formatBefore(
  kind: MemberUpdateChangeKind,
  before: GuildMember | PartialGuildMember,
  roleNames: string[],
): string {
  switch (kind) {
    case 'nickname':
      return before.nickname ?? '∅';
    case 'roles_added':
      return '∅';
    case 'roles_removed':
      return roleNames.length > 0 ? roleNames.join(', ') : '∅';
    case 'timeout':
      return before.communicationDisabledUntilTimestamp === null ||
        before.communicationDisabledUntilTimestamp === undefined
        ? '∅'
        : `<t:${Math.floor(before.communicationDisabledUntilTimestamp / 1000)}:F>`;
  }
}

function formatAfter(
  kind: MemberUpdateChangeKind,
  after: GuildMember | PartialGuildMember,
  roleNames: string[],
): string {
  switch (kind) {
    case 'nickname':
      return after.nickname ?? '∅';
    case 'roles_added':
      return roleNames.length > 0 ? roleNames.join(', ') : '∅';
    case 'roles_removed':
      return '∅';
    case 'timeout':
      return after.communicationDisabledUntilTimestamp === null ||
        after.communicationDisabledUntilTimestamp === undefined
        ? '∅'
        : `<t:${Math.floor(after.communicationDisabledUntilTimestamp / 1000)}:F>`;
  }
}
