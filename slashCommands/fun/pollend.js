const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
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
        // Every answer here is ephemeral, so the deferral can be too — closePoll edits
        // the poll message and tallies votes, which is more work than the 3s deadline
        // comfortably allows.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const messageId = interaction.options.getString('message_id');
        const poll = await PollSchema.findOne({ messageId, guildId: interaction.guildId, ended: false });

        if (!poll)
            return interaction.editReply({ content: 'Aucun sondage en cours avec cet identifiant de message.' });

        const isHost = poll.hostId === interaction.user.id;
        const isAdmin = interaction.member.permissions.has(PermissionFlagsBits.ManageGuild);

        if (!isHost && !isAdmin)
            return interaction.editReply({ content: 'Seul le créateur du sondage ou un administrateur peut le terminer.' });

        await interaction.editReply({ content: 'Fin du sondage...' });
        await closePoll(interaction.client, poll._id);
    },
};
