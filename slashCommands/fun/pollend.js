const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const PollSchema = require('../../models/PollSchema');
const { closePoll } = require('./poll');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('pollend')
        .setDescription('End an active poll early.')
        .setDescriptionLocalizations({ fr: 'Termine un sondage en cours avant l\'heure.' })
        .addStringOption(o =>
            o.setName('message_id')
             .setDescription('The message ID of the poll to end')
             .setDescriptionLocalizations({ fr: 'L\'identifiant du message du sondage à terminer' })
             .setRequired(true)
        ),

    async execute(interaction) {
        const messageId = interaction.options.getString('message_id');
        const poll = await PollSchema.findOne({ messageId, guildId: interaction.guildId, ended: false });

        if (!poll)
            return interaction.reply({ content: 'Aucun sondage en cours avec cet identifiant de message.', ephemeral: true });

        const isHost = poll.hostId === interaction.user.id;
        const isAdmin = interaction.member.permissions.has(PermissionFlagsBits.ManageGuild);

        if (!isHost && !isAdmin)
            return interaction.reply({ content: 'Seul le créateur du sondage ou un administrateur peut le terminer.', ephemeral: true });

        await interaction.reply({ content: 'Fin du sondage...', ephemeral: true });
        await closePoll(interaction.client, poll._id);
    },
};
