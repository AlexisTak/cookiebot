jest.mock('../../models/HeistSchema', () => ({ findOneAndUpdate: jest.fn() }));
jest.mock('../../utils/economy', () => ({
    updateBalance: jest.fn().mockResolvedValue({}),
    formatBalance: n => String(n),
}));
jest.mock('../../utils/random', () => ({ shuffle: jest.fn() }));

const HeistSchema = require('../../models/HeistSchema');
const { updateBalance } = require('../../utils/economy');
const { shuffle } = require('../../utils/random');
const { launchHeist } = require('../../utils/heist');

const CREW = [
    { userId: 'u1', username: 'One' },
    { userId: 'u2', username: 'Two' },
    { userId: 'u3', username: 'Three' },
    { userId: 'u4', username: 'Four' },
];

function makeMessage() {
    return { id: 'm1', edit: jest.fn().mockResolvedValue({}) };
}

describe('launchHeist crew selection', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        HeistSchema.findOneAndUpdate.mockResolvedValue({ messageId: 'm1', entryFee: 100, leaderId: 'u1', members: CREW });
        // Order of Math.random() calls: heist succeeds (< 0.45 for a 4-member crew),
        // caught count = floor(4 * 0.9 * 0.4) = 1, payout multiplier = 1.5x.
        jest.spyOn(Math, 'random')
            .mockReturnValueOnce(0.1)
            .mockReturnValueOnce(0.9)
            .mockReturnValueOnce(0);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('draws the caught crew from the unbiased shuffle helper', async () => {
        shuffle.mockReturnValue([...CREW].reverse());

        await launchHeist(makeMessage(), { id: 'g1' });

        expect(shuffle).toHaveBeenCalledWith(CREW);

        // Shuffled order is u4, u3, u2, u1 — so u4 is the one caught and earns nothing,
        // while the three survivors split a 600-coin pot (400 * 1.5) evenly.
        const paid = updateBalance.mock.calls.map(([userId, , amount]) => [userId, amount]);
        expect(paid).toEqual([['u3', 200], ['u2', 200], ['u1', 200]]);
    });
});
