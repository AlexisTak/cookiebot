const { EmbedBuilder } = require('discord.js');
const { getLogChannel } = require('../utils/logger');
const { getWelcomeConfig, formatMessage } = require('../utils/welcome');
const { getGuildConfig } = require('../utils/guildConfig');
const { handleJoin } = require('../utils/antiRaid');
const log = require('../utils/log');
const logger = log.scope('autorole');

module.exports = {
    name: 'guildMemberAdd',
    async execute(member) {
        const [logChannel, welcomeConfig, guildConfig] = await Promise.all([
            getLogChannel(member.guild).catch(() => null),
            getWelcomeConfig(member.guild).catch(() => null),
            getGuildConfig(member.guild.id).catch(() => null),
        ]);

        // Anti-raid check: returns true synchronously if the member should be quarantined.
        // The role is assigned after a short delay so Discord's join log fires cleanly first.
        // Autorole and welcome are skipped for quarantined members; the join log still runs.
        const quarantined = handleJoin(member, guildConfig);

        if (!quarantined && guildConfig?.autoroleId) {
            const role = member.guild.roles.cache.get(guildConfig.autoroleId);
            if (role) {
                await member.roles.add(role).catch(err =>
                    logger.error(`Failed to assign role ${role.id} to ${member.id}:`, err)
                );
            }
        }

        if (!quarantined && welcomeConfig) {
            // Only the joining member may be pinged. The template is set by anyone with Manage Guild,
            // which does not grant the right to mention everyone — without this whitelist a template
            // containing @everyone would mass-ping the server on every join.
            await welcomeConfig.channel.send({
                content: formatMessage(welcomeConfig.message, member),
                allowedMentions: { users: [member.user.id] },
            }).catch(() => {});
        }

        if (!logChannel) return;

        const accountAge = Math.floor((Date.now() - member.user.createdTimestamp) / 86_400_000);

        const embed = new EmbedBuilder()
            .setColor(Math.floor(Math.random() * 0xFFFFFF))
            .setAuthor({
                name: member.user.username,
                iconURL: member.user.displayAvatarURL({ size: 64 }),
            })
            .setDescription(`**${member.user.username}** a rejoint le serveur`)
            .addFields(
                { name: 'Identifiant du membre', value: `\`${member.user.id}\``, inline: true },
                { name: 'Ancienneté du compte', value: `${accountAge} day${accountAge !== 1 ? 's' : ''}`, inline: true },
                { name: 'Nombre de membres', value: `${member.guild.memberCount}`, inline: true },
                { name: 'Compte créé le', value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:F>`, inline: false }
            )
            .setThumbnail(member.user.displayAvatarURL({ size: 128 }))
            .setTimestamp();

        await logChannel.send({ embeds: [embed] }).catch(() => {});
    },
};