const { MessageFlags } = require('discord.js');
const PollSchema = require('../../models/PollSchema');
const { buildEmbed, buildButtons } = require('../../slashCommands/fun/poll');

module.exports = {
    type: 'button',
    prefix: 'poll_vote_',

    async execute(interaction) {
        const optionIndex = String(interaction.customId.replace('poll_vote_', ''));
        const poll = await PollSchema.findOne({ messageId: interaction.message.id, ended: false });

        if (!poll)
            return interaction.reply({ content: 'Ce sondage est déjà terminé.', flags: MessageFlags.Ephemeral });

        const userId = interaction.user.id;

        let previousIndex = null;
        for (const [key, voters] of poll.votes) {
            if (voters.includes(userId)) {
                previousIndex = key;
                break;
            }
        }

        const toggled = previousIndex === optionIndex;

        // One atomic write: pull the voter out of whatever they had picked, and add them to the new
        // option unless they clicked the same one again. Mutating the document and calling save()
        // wrote back a whole stale tally, so two people voting at once lost one of the two votes.
        const update = {};
        if (previousIndex !== null) {
            update.$pull = { [`votes.${previousIndex}`]: userId };
        }
        if (!toggled) {
            update.$addToSet = { [`votes.${optionIndex}`]: userId };
        }

        const updated = await PollSchema.findOneAndUpdate(
            { messageId: interaction.message.id, ended: false },
            update,
            { new: true },
        );

        if (!updated)
            return interaction.reply({ content: 'Ce sondage est déjà terminé.', flags: MessageFlags.Ephemeral });

        await interaction.reply({
            content: toggled ? 'Your vote has been removed.' : `You voted for ${poll.options[Number(optionIndex)]}.`,
            flags: MessageFlags.Ephemeral,
        });

        const updatedEmbed = buildEmbed(poll.question, poll.options, updated.votes, interaction.message.embeds[0]?.footer?.text?.split(' • ')[0].replace('Poll by ', '') ?? 'Unknown', poll.endsAt, false);
        await interaction.message.edit({ embeds: [updatedEmbed], components: [buildButtons(poll.options)] });
    },
};
