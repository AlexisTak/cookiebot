const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('lockdown')
        .setDescription('Lock or unlock the current channel so no one can send messages.')
        .setDescriptionLocalizations({ fr: 'Verrouille ou déverrouille le salon actuel pour empêcher l\'envoi de messages.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
        .addSubcommand(sub =>
            sub.setName('lock')
                .setDescription('Prevent everyone from sending messages in this channel.')
                .setDescriptionLocalizations({ fr: 'Empêche tout le monde d\'envoyer des messages dans ce salon.' })
                .addStringOption(o =>
                    o.setName('reason')
                        .setDescription('Optional reason shown in the channel notice.')
                        .setDescriptionLocalizations({ fr: 'Raison facultative affichée dans l\'avis du salon.' })
                        .setRequired(false)))
        .addSubcommand(sub =>
            sub.setName('remove')
                .setDescription('Restore normal messaging permissions in this channel.')
                .setDescriptionLocalizations({ fr: 'Rétablit les permissions d\'envoi de messages normales dans ce salon.' })),

    permissions: PermissionFlagsBits.ManageChannels,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const { channel, guild } = interaction;
        const sub = interaction.options.getSubcommand();
        const everyoneRole = guild.roles.everyone;

        if (!channel.permissionOverwrites) {
            return interaction.editReply({ content: 'Ce type de salon ne gère pas les permissions personnalisées.' });
        }

        if (sub === 'lock') {
            const reason = interaction.options.getString('reason');

            const existing = channel.permissionOverwrites.cache.get(everyoneRole.id);
            if (existing?.deny.has(PermissionFlagsBits.SendMessages)) {
                return interaction.editReply({ content: 'Ce salon est déjà verrouillé.' });
            }

            await channel.permissionOverwrites.edit(
                everyoneRole,
                { SendMessages: false },
                { reason: `Channel lockdown by ${interaction.user.tag}${reason ? `: ${reason}` : ''}` }
            );

            const notice = `🔒 This channel has been locked by a moderator.${reason ? ` **Reason:** \`${reason}\`` : ''}`;

            await interaction.editReply({ content: `🔒 ${channel} est désormais verrouillé.` });
            await interaction.followUp({ content: notice });
        }

        if (sub === 'remove') {
            const existing = channel.permissionOverwrites.cache.get(everyoneRole.id);
            if (!existing?.deny.has(PermissionFlagsBits.SendMessages)) {
                return interaction.editReply({ content: 'Ce salon n\'est pas verrouillé.' });
            }

            await channel.permissionOverwrites.edit(
                everyoneRole,
                { SendMessages: null },
                { reason: `Channel lockdown removed by ${interaction.user.tag}` }
            );

            await interaction.editReply({ content: `🔓 ${channel} a été déverrouillé.` });
            await interaction.followUp({ content: '🔓 Ce salon a été déverrouillé.' });
        }
    },
};
