const { EmbedBuilder } = require('discord.js');
const { getLogChannel } = require('../utils/logger');
const { runAutoMod } = require('../utils/automod');
const { getCachedGuildConfig } = require('../utils/guildConfig');
const log = require('../utils/log');
const logger = log.scope('messageUpdate');

module.exports = {
    name: 'messageUpdate',
    async execute(oldMessage, newMessage, client) {
        if (!newMessage.guild) return;
        if (newMessage.author?.bot) return;
        if (oldMessage.content === newMessage.content) return;

        // Auto-mod runs on the edited content, before anything caches or logs it: otherwise posting
        // something harmless and editing it into a banned word, an invite or a mention flood would
        // slip past every filter, and /editsnipe would happily hand the content back.
        try {
            const guildData = await getCachedGuildConfig(newMessage.guild.id);
            if (guildData?.automodEnabled) {
                const actioned = await runAutoMod(newMessage, guildData, { checkSpam: false });
                if (actioned) return;
            }
        } catch (error) {
            logger.error('Auto-mod on edit failed:', error);
        }

        if (!client.editSnipeCache) client.editSnipeCache = new Map();
        if (oldMessage.content) {
            const editedAt = new Date();
            client.editSnipeCache.set(newMessage.channelId, {
                before: oldMessage.content,
                after: newMessage.content,
                author: newMessage.author,
                editedAt,
                messageURL: newMessage.url,
            });
            setTimeout(() => {
                const entry = client.editSnipeCache.get(newMessage.channelId);
                if (entry?.editedAt === editedAt) client.editSnipeCache.delete(newMessage.channelId);
            }, 5 * 60 * 1000);
        }

        const logChannel = await getLogChannel(newMessage.guild).catch(() => null);
        if (!logChannel) return;

        const author = newMessage.author;
        const embed = new EmbedBuilder()
            .setColor(Math.floor(Math.random() * 0xFFFFFF))
            .setAuthor({
                name: author.username,
                iconURL: author.displayAvatarURL({ size: 64 }),
            })
            .setDescription(`**${author.username}** a modifié un message dans <#${newMessage.channelId}> — [Aller au message](${newMessage.url})`)
            .addFields(
                { name: 'Identifiant du membre', value: `\`${author.id}\``, inline: true },
                { name: 'Identifiant du salon', value: `\`${newMessage.channelId}\``, inline: true },
                { name: 'Avant', value: oldMessage.content || '*Unknown*' },
                { name: 'Après', value: newMessage.content || '*Empty*' }
            )
            .setTimestamp();

        await logChannel.send({ embeds: [embed] }).catch(() => {});
    },
};