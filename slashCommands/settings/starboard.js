const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags, EmbedBuilder } = require('discord.js');
const { getGuildConfig, updateGuildConfig, ensureGuildConfig, invalidateGuildConfig } = require('../../utils/guildConfig');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('starboard')
        .setDescription('Configure the starboard for this server.')
        .setDescriptionLocalizations({ fr: 'Configure le salon des favoris de ce serveur.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Set the starboard channel (enables starboard automatically).')
                .setDescriptionLocalizations({ fr: 'Définit le salon des favoris (l\'active automatiquement).' })
                .addChannelOption(o =>
                    o.setName('channel')
                        .setDescription('Channel where starred messages will be reposted.')
                        .setDescriptionLocalizations({ fr: 'Salon où les messages étoilés seront republiés.' })
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('emoji')
                .setDescription('Set the emoji that triggers the starboard (default: ⭐).')
                .setDescriptionLocalizations({ fr: 'Définit l\'émoji qui déclenche le salon des favoris (⭐ par défaut).' })
                .addStringOption(o =>
                    o.setName('emoji')
                        .setDescription('The emoji to use (e.g. ⭐ or a custom emoji name).')
                        .setDescriptionLocalizations({ fr: 'L\'émoji à utiliser (ex. ⭐ ou le nom d\'un émoji personnalisé).' })
                        .setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('threshold')
                .setDescription('Set the minimum number of star reactions needed to post to the starboard.')
                .setDescriptionLocalizations({ fr: 'Définit le nombre minimal de réactions étoile nécessaires pour publier dans le salon des favoris.' })
                .addIntegerOption(o =>
                    o.setName('count')
                        .setDescription('Minimum star count (default: 3).')
                        .setDescriptionLocalizations({ fr: 'Nombre minimal d\'étoiles (3 par défaut).' })
                        .setMinValue(1)
                        .setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('toggle')
                .setDescription('Enable or disable the starboard without changing any settings.')
                .setDescriptionLocalizations({ fr: 'Active ou désactive le salon des favoris sans modifier les réglages.' }))
        .addSubcommand(sub =>
            sub.setName('view')
                .setDescription('View the current starboard configuration.')
                .setDescriptionLocalizations({ fr: 'Affiche la configuration actuelle du salon des favoris.' })),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const { guild } = interaction;
        const sub = interaction.options.getSubcommand();

        if (sub === 'set') {
            const channel = interaction.options.getChannel('channel');
            await updateGuildConfig(guild.id, {
                starboardChannelId: channel.id,
                starboardEnabled: true,
            });
            return interaction.editReply({
                content: `Salon des favoris activé ! Les messages étoilés seront publiés dans ${channel}.`,
            });
        }

        if (sub === 'emoji') {
            const emoji = interaction.options.getString('emoji').trim();
            await updateGuildConfig(guild.id, { starboardEmoji: emoji });
            return interaction.editReply({
                content: `Émoji du salon des favoris défini sur **${emoji}**.`,
            });
        }

        if (sub === 'threshold') {
            const count = interaction.options.getInteger('count');
            await updateGuildConfig(guild.id, { starboardThreshold: count });
            return interaction.editReply({
                content: `Seuil du salon des favoris défini sur **${count}** réaction${count === 1 ? '' : 's'}.`,
            });
        }

        if (sub === 'toggle') {
            const guildData = await ensureGuildConfig(guild.id);
            guildData.starboardEnabled = !guildData.starboardEnabled;
            await guildData.save();
            // save() bypasses updateGuildConfig, so drop the cached snapshot by hand.
            invalidateGuildConfig(guild.id);
            const status = guildData.starboardEnabled ? '**activé**' : '**désactivé**';
            return interaction.editReply({
                content: `Le salon des favoris est désormais ${status} sur **${guild.name}**.`,
            });
        }

        if (sub === 'view') {
            const config = await getGuildConfig(guild.id);
            const channel = config?.starboardChannelId
                ? guild.channels.cache.get(config.starboardChannelId)
                : null;

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setTitle('Configuration du salon des favoris')
                .addFields(
                    { name: 'Status',    value: config?.starboardEnabled ? '✅ Enabled' : '❌ Disabled', inline: true },
                    { name: 'Channel',   value: channel ? `${channel}` : '_Not set_', inline: true },
                    { name: 'Emoji',     value: config?.starboardEmoji ?? '⭐', inline: true },
                    { name: 'Threshold', value: `${config?.starboardThreshold ?? 3} reaction${(config?.starboardThreshold ?? 3) === 1 ? '' : 's'}`, inline: true },
                    { name: 'Ignore NSFW', value: config?.starboardIgnoreNsfw !== false ? '✅ Yes' : '❌ No', inline: true },
                );

            return interaction.editReply({ embeds: [embed] });
        }
    },
};
