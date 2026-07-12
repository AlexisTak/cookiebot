const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { updateGuildConfig } = require('../../utils/guildConfig');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('welcome')
        .setDescription('Manage member join announcements.')
        .setDescriptionLocalizations({ fr: 'Gère les annonces d\'arrivée des membres.' })
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Set the channel and message for member join announcements.')
                .setDescriptionLocalizations({ fr: 'Définit le salon et le message des annonces d\'arrivée.' })
                .addChannelOption(option =>
                    option.setName('channel')
                        .setDescription('The text channel to send welcome messages to')
                        .setDescriptionLocalizations({ fr: 'Le salon textuel où envoyer les messages de bienvenue' })
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true))
                .addStringOption(option =>
                    option.setName('message')
                        .setDescription('Custom message. Use {user} for a mention and {server} for the server name.')
                        .setDescriptionLocalizations({ fr: 'Message personnalisé. Utilise {user} pour une mention et {server} pour le nom du serveur.' })
                        .setRequired(false))
        )
        .addSubcommand(sub =>
            sub.setName('unset')
                .setDescription('Disable welcome messages for this server.')
                .setDescriptionLocalizations({ fr: 'Désactive les messages de bienvenue de ce serveur.' })
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        if (sub === 'set') {
            const channel = interaction.options.getChannel('channel');
            const message = interaction.options.getString('message');

            const fields = { welcomeChannelId: channel.id };
            if (message) fields.welcomeMessage = message;

            await updateGuildConfig(interaction.guild.id, fields);

            const preview = message ?? 'Welcome to **{server}**, {user}!';
            return interaction.editReply({
                content: `Salon de bienvenue défini sur ${channel}.\nMessage : \`${preview}\``,
            });
        }

        if (sub === 'unset') {
            await updateGuildConfig(interaction.guild.id, { welcomeChannelId: null, welcomeMessage: null });

            return interaction.editReply({ content: 'Les messages de bienvenue ont été désactivés.' });
        }
    },
};
