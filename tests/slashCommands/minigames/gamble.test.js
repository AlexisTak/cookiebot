jest.mock('../../../utils/economy', () => ({
    updateBalance: jest.fn(),
    formatBalance: (n) => n.toLocaleString('en-US'),
}));

const { updateBalance } = require('../../../utils/economy');
const gamble = require('../../../slashCommands/minigames/gamble');

function makeCollector() {
    const handlers = {};
    return { on: jest.fn((event, fn) => { handlers[event] = fn; }), handlers };
}

function makeInteraction({ amount = 100 } = {}) {
    const collector = makeCollector();
    const response = { createMessageComponentCollector: jest.fn().mockReturnValue(collector) };
    return {
        id: 'interaction1',
        options: { getInteger: jest.fn().mockReturnValue(amount) },
        user: { id: 'user1' },
        guild: { id: 'g1' },
        deferReply: jest.fn().mockResolvedValue({}),
        editReply: jest.fn().mockResolvedValue(response),
        _collector: collector,
    };
}

// The stake is taken up front (escrow) and paid back on a win or a tie. Deducting only on a loss
// would let a player open several games with the same credits: every win pays out, while the losing
// deductions silently fail once the balance is empty.
describe('gamble command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        updateBalance.mockResolvedValue({ balance: 400 });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('takes the bet up front before showing the buttons', async () => {
        const interaction = makeInteraction({ amount: 100 });
        jest.spyOn(Math, 'random').mockReturnValue(0.5);

        await gamble.execute(interaction);

        expect(updateBalance).toHaveBeenCalledWith('user1', 'g1', -100);
        expect(interaction.editReply).toHaveBeenCalledWith(
            expect.objectContaining({ embeds: expect.any(Array), components: expect.any(Array) })
        );
    });

    test('refuses the game when the bet cannot be taken', async () => {
        const interaction = makeInteraction({ amount: 1000 });
        updateBalance.mockResolvedValue(null); // insufficient funds — the debit did not apply

        await gamble.execute(interaction);

        expect(interaction.editReply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining("n'as pas assez de crédits") })
        );
        expect(interaction._collector.on).not.toHaveBeenCalled();
    });

    test('pays twice the bet on a win — the stake plus the winnings', async () => {
        const interaction = makeInteraction({ amount: 100 });
        const spy = jest.spyOn(Math, 'random').mockReturnValueOnce(0.1);
        await gamble.execute(interaction);
        spy.mockReturnValue(0.9);
        updateBalance.mockClear();

        const i = { customId: 'gamble_interaction1_higher', update: jest.fn().mockResolvedValue({}) };
        await interaction._collector.handlers.collect(i);

        expect(updateBalance).toHaveBeenCalledWith('user1', 'g1', 200);
    });

    test('keeps the already-taken stake on a loss', async () => {
        const interaction = makeInteraction({ amount: 100 });
        const spy = jest.spyOn(Math, 'random').mockReturnValueOnce(0.9);
        await gamble.execute(interaction);
        spy.mockReturnValue(0.1);
        updateBalance.mockClear();

        const i = { customId: 'gamble_interaction1_higher', update: jest.fn().mockResolvedValue({}) };
        await interaction._collector.handlers.collect(i);

        expect(updateBalance).not.toHaveBeenCalled();
    });

    test('refunds the stake on a tie', async () => {
        const interaction = makeInteraction({ amount: 100 });
        jest.spyOn(Math, 'random').mockReturnValue(0.5);
        await gamble.execute(interaction);
        updateBalance.mockClear();

        const i = { customId: 'gamble_interaction1_higher', update: jest.fn().mockResolvedValue({}) };
        await interaction._collector.handlers.collect(i);

        expect(updateBalance).toHaveBeenCalledWith('user1', 'g1', 100);
        expect(i.update).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Égalité') })
        );
    });

    // Without this the stake is simply confiscated when the player walks away from the buttons.
    test('refunds the stake when the player never answers', async () => {
        const interaction = makeInteraction({ amount: 100 });
        jest.spyOn(Math, 'random').mockReturnValue(0.5);
        await gamble.execute(interaction);
        updateBalance.mockClear();

        await interaction._collector.handlers.end([], 'time');

        expect(updateBalance).toHaveBeenCalledWith('user1', 'g1', 100);
    });
});
