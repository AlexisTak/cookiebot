const { SlashCommandBuilder, EmbedBuilder, ChannelType, MessageFlags } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('server')
        .setDescription('Show server information and assets.')
        .setDescriptionLocalizations({ fr: 'Affiche les informations et les ressources du serveur.' })
        .addSubcommand(sub =>
            sub.setName('info')
                .setDescription('Display information about the server')
                .setDescriptionLocalizations({ fr: 'Affiche les informations du serveur' }))
        .addSubcommand(sub =>
            sub.setName('icon')
                .setDescription("Show the server's icon")
                .setDescriptionLocalizations({ fr: 'Affiche l\'icône du serveur' }))
        .addSubcommand(sub =>
            sub.setName('banner')
                .setDescription("Show the server's banner")
                .setDescriptionLocalizations({ fr: 'Affiche la bannière du serveur' })),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const guild = interaction.guild;

        // Only this branch does I/O — `icon` and `banner` read the cache. Deferring
        // just here keeps their "no icon / no banner" answers ephemeral, which a
        // blanket deferral would have made public.
        if (sub === 'info') {
            await interaction.deferReply();
            const channels = await guild.channels.fetch();

            const textChannels = channels.filter(c => c.type === ChannelType.GuildText).size;
            const voiceChannels = channels.filter(c => c.type === ChannelType.GuildVoice).size;
            const categories = channels.filter(c => c.type === ChannelType.GuildCategory).size;
            const stageChannels = channels.filter(c => c.type === ChannelType.GuildStageVoice).size;
            const newsChannels = channels.filter(c => c.type === ChannelType.GuildAnnouncement).size;
            const threadChannels = channels.filter(c => [ChannelType.PublicThread, ChannelType.PrivateThread, ChannelType.AnnouncementThread].includes(c.type)).size;
            const totalChannels = textChannels + voiceChannels + threadChannels + categories + stageChannels + newsChannels;

            const bots = guild.members.cache.filter(member => member.user.bot).size;
            const humans = guild.memberCount - bots;

            const embed = new EmbedBuilder()
                .setTitle('Informations du serveur')
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setThumbnail(guild.iconURL({ dynamic: true }))
                .addFields(
                    {
                        name: '🛡️ | Général',
                        value: `➥ **Propriétaire :** <@${guild.ownerId}>\n➥ **Nom :** ${guild.name}\n➥ **Créé :** <t:${Math.floor(guild.createdTimestamp / 1000)}:R>\n➥ **Vérification :** ${guild.verificationLevel}\n➥ **Boosts :** ${guild.premiumSubscriptionCount}`
                    },
                    {
                        name: '👥 | Membres',
                        value: `➥ **Total :** ${guild.memberCount}\n➥ **Humains :** ${humans}\n➥ **Bots :** ${bots}`
                    },
                    {
                        name: '🎭 | Rôles',
                        value: `➥ **Total :** ${guild.roles.cache.size}`
                    },
                    {
                        name: '💬 | Salons',
                        value: `➥ **Texte :** ${textChannels}\n➥ **Vocaux :** ${voiceChannels}\n➥ **Fils :** ${threadChannels}\n➥ **Catégories :** ${categories}\n➥ **Conférences :** ${stageChannels}\n➥ **Annonces :** ${newsChannels}\n\n➥ **Total :** ${totalChannels}`
                    },
                    {
                        name: '😎 | Ressources',
                        value: `➥ **Émojis animés :** ${guild.emojis.cache.filter(e => e.animated).size}\n➥ **Émojis fixes :** ${guild.emojis.cache.filter(e => !e.animated).size}\n➥ **Stickers :** ${guild.stickers.cache.size}`
                    }
                )
                .setFooter({ text: `Demandé par ${interaction.user.tag}`, iconURL: interaction.user.displayAvatarURL() })
                .setTimestamp();

            return interaction.editReply({ embeds: [embed] });
        }

        if (sub === 'icon') {
            const icon = guild.iconURL({ size: 4096, dynamic: true });
            if (!icon) return interaction.reply({ content: 'Ce serveur n\'a pas d\'icône.', flags: MessageFlags.Ephemeral });

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setTitle(`${guild.name} — Icône`)
                .setDescription(`[png](${guild.iconURL({ size: 2048, extension: 'png' })}) | [jpg](${guild.iconURL({ size: 2048, extension: 'jpg' })}) | [webp](${guild.iconURL({ size: 2048, extension: 'webp' })})`)
                .setImage(icon)
                .setFooter({ text: `Demandé par ${interaction.user.tag}`, iconURL: interaction.user.displayAvatarURL() })
                .setTimestamp();

            return interaction.reply({ embeds: [embed] });
        }

        if (sub === 'banner') {
            const banner = guild.bannerURL({ size: 4096, dynamic: true });
            if (!banner) return interaction.reply({ content: 'Ce serveur n\'a pas de bannière. Les bannières nécessitent un serveur boosté (niveau 2 ou plus).', flags: MessageFlags.Ephemeral });

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setTitle(`${guild.name} — Bannière`)
                .setDescription(`[png](${guild.bannerURL({ size: 2048, extension: 'png' })}) | [jpg](${guild.bannerURL({ size: 2048, extension: 'jpg' })}) | [webp](${guild.bannerURL({ size: 2048, extension: 'webp' })})`)
                .setImage(banner)
                .setFooter({ text: `Demandé par ${interaction.user.tag}`, iconURL: interaction.user.displayAvatarURL() })
                .setTimestamp();

            return interaction.reply({ embeds: [embed] });
        }
    },
};
