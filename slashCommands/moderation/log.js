const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { updateGuildConfig } = require('../../utils/guildConfig');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('log')
        .setDescription('Manage server event logging.')
        .setDescriptionLocalizations({ fr: 'Gère la journalisation des événements du serveur.' })
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Set the channel where server events will be logged.')
                .setDescriptionLocalizations({ fr: 'Définit le salon où seront journalisés les événements du serveur.' })
                .addChannelOption(option =>
                    option.setName('channel')
                        .setDescription('The text channel to send logs to')
                        .setDescriptionLocalizations({ fr: 'Le salon textuel où envoyer les journaux' })
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true))
        )
        .addSubcommand(sub =>
            sub.setName('unset')
                .setDescription('Disable event logging for this server.')
                .setDescriptionLocalizations({ fr: 'Désactive la journalisation des événements de ce serveur.' })
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        if (sub === 'set') {
            const channel = interaction.options.getChannel('channel');

            await updateGuildConfig(interaction.guild.id, { logChannelId: channel.id });

            return interaction.editReply({ content: `Salon de journalisation défini sur ${channel}.` });
        }

        if (sub === 'unset') {
            await updateGuildConfig(interaction.guild.id, { logChannelId: null });

            return interaction.editReply({ content: 'La journalisation des événements a été désactivée.' });
        }
    },
};
