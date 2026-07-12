jest.mock('../../../models/PollSchema', () => ({ findOne: jest.fn(), findOneAndUpdate: jest.fn() }));
jest.mock('../../../slashCommands/fun/poll', () => ({
    buildEmbed: jest.fn().mockReturnValue({}),
    buildButtons: jest.fn().mockReturnValue([]),
}));

const PollSchema = require('../../../models/PollSchema');
const pollVote = require('../../../handlers/components/pollVote');

function makePoll(votes) {
    return {
        question: 'Best language?',
        options: ['JS', 'Rust'],
        votes: new Map(Object.entries(votes)),
        endsAt: null,
        ended: false,
    };
}

function makeInteraction(optionIndex, userId = 'user1') {
    return {
        customId: `poll_vote_${optionIndex}`,
        user: { id: userId },
        message: {
            id: 'msg1',
            embeds: [{ footer: { text: 'Poll by Someone • ends' } }],
            edit: jest.fn().mockResolvedValue({}),
        },
        reply: jest.fn().mockResolvedValue({}),
    };
}

// Votes used to be applied by mutating the document and calling save(): two people voting at the
// same moment both wrote back their own copy of the tally, and one of the two votes vanished.
// Every write is a single atomic update now — like giveaway entries and suggestion votes.
describe('poll vote button', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        PollSchema.findOneAndUpdate.mockResolvedValue(makePoll({ 0: ['user1'], 1: [] }));
    });

    test('records a vote atomically instead of saving the whole document', async () => {
        PollSchema.findOne.mockResolvedValue(makePoll({ 0: [], 1: [] }));
        const poll = await PollSchema.findOne();
        expect(poll.save).toBeUndefined(); // the handler has no document to save

        await pollVote.execute(makeInteraction(0));

        expect(PollSchema.findOneAndUpdate).toHaveBeenCalledWith(
            { messageId: 'msg1', ended: false },
            expect.objectContaining({ $addToSet: { 'votes.0': 'user1' } }),
            expect.anything()
        );
    });

    test('moves a vote from the previous option to the new one in one write', async () => {
        PollSchema.findOne.mockResolvedValue(makePoll({ 0: ['user1'], 1: [] }));

        await pollVote.execute(makeInteraction(1));

        const [, update] = PollSchema.findOneAndUpdate.mock.calls[0];
        expect(update.$addToSet).toEqual({ 'votes.1': 'user1' });
        expect(update.$pull).toEqual({ 'votes.0': 'user1' });
    });

    test('clicking the same option again removes the vote', async () => {
        PollSchema.findOne.mockResolvedValue(makePoll({ 0: ['user1'], 1: [] }));
        const interaction = makeInteraction(0);

        await pollVote.execute(interaction);

        const [, update] = PollSchema.findOneAndUpdate.mock.calls[0];
        expect(update.$pull).toEqual({ 'votes.0': 'user1' });
        expect(update.$addToSet).toBeUndefined();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('removed') })
        );
    });

    test('refuses to vote on a poll that has ended', async () => {
        PollSchema.findOne.mockResolvedValue(null);
        const interaction = makeInteraction(0);

        await pollVote.execute(interaction);

        expect(PollSchema.findOneAndUpdate).not.toHaveBeenCalled();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('est déjà terminé') })
        );
    });
});
