const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { updateGuildConfig } = require('../../utils/guildConfig');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('farewell')
        .setDescription('Manage member leave announcements.')
        .setDescriptionLocalizations({ fr: 'Gère les annonces de départ des membres.' })
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Set the channel and message for member leave announcements.')
                .setDescriptionLocalizations({ fr: 'Définit le salon et le message des annonces de départ.' })
                .addChannelOption(option =>
                    option.setName('channel')
                        .setDescription('The text channel to send farewell messages to')
                        .setDescriptionLocalizations({ fr: 'Le salon textuel où envoyer les messages d\'au revoir' })
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true))
                .addStringOption(option =>
                    option.setName('message')
                        .setDescription('Custom message. Use {user} for the username and {server} for the server name.')
                        .setDescriptionLocalizations({ fr: 'Message personnalisé. Utilise {user} pour le pseudo et {server} pour le nom du serveur.' })
                        .setRequired(false))
        )
        .addSubcommand(sub =>
            sub.setName('unset')
                .setDescription('Disable farewell messages for this server.')
                .setDescriptionLocalizations({ fr: 'Désactive les messages d\'au revoir de ce serveur.' })
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        if (sub === 'set') {
            const channel = interaction.options.getChannel('channel');
            const message = interaction.options.getString('message');

            const fields = { farewellChannelId: channel.id };
            if (message) fields.farewellMessage = message;

            await updateGuildConfig(interaction.guild.id, fields);

            const preview = message ?? '**{user}** has left **{server}**.';
            return interaction.editReply({
                content: `Salon d'au revoir défini sur ${channel}.\nMessage : \`${preview}\``,
            });
        }

        if (sub === 'unset') {
            await updateGuildConfig(interaction.guild.id, { farewellChannelId: null, farewellMessage: null });

            return interaction.editReply({ content: 'Les messages d\'au revoir ont été désactivés.' });
        }
    },
};
