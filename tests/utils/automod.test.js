jest.mock('../../models/WarnSchema', () => ({ create: jest.fn(), countDocuments: jest.fn() }));
jest.mock('../../utils/logger', () => ({ getLogChannel: jest.fn() }));
jest.mock('../../utils/warnThresholds', () => ({ checkWarnThresholds: jest.fn() }));
jest.mock('../../utils/cases', () => ({ createCase: jest.fn() }));

const { PermissionFlagsBits } = require('discord.js');
const { getLogChannel } = require('../../utils/logger');
const { runAutoMod } = require('../../utils/automod');

const DELETE_CONFIG = {
    automodEnabled: true,
    automodAction: 'delete',
    automodBannedWords: true,
    automodBannedWordList: ['badword'],
    automodInvites: true,
    automodMentions: true,
    automodMentionLimit: 3,
    automodSpam: true,
};

// The spam tracker is a module-level Map keyed by guild:user, so any test that exercises the spam
// filter must use its own author id — otherwise counts leak in from the tests that ran before it.
function makeMessage({ content = 'hello', mentions = 0, permissions = [], authorId = 'user1' } = {}) {
    return {
        content,
        guild: { id: 'g1', name: 'Guild' },
        channel: { id: 'c1' },
        author: {
            id: authorId,
            username: 'User',
            send: jest.fn().mockResolvedValue({}),
            displayAvatarURL: jest.fn().mockReturnValue('https://example.com/a.png'),
        },
        member: { permissions: { has: (perm) => permissions.includes(perm) } },
        mentions: { users: { size: mentions }, roles: { size: 0 } },
        client: { user: { id: 'bot1' } },
        delete: jest.fn().mockResolvedValue({}),
    };
}

describe('runAutoMod', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        getLogChannel.mockResolvedValue(null);
    });

    test('does nothing when auto-mod is disabled', async () => {
        const message = makeMessage({ content: 'badword' });

        expect(await runAutoMod(message, { automodEnabled: false })).toBe(false);
        expect(message.delete).not.toHaveBeenCalled();
    });

    test('deletes a message containing a banned word', async () => {
        const message = makeMessage({ content: 'you are a badword' });

        expect(await runAutoMod(message, DELETE_CONFIG)).toBe(true);
        expect(message.delete).toHaveBeenCalled();
    });

    test('matches a banned word case-insensitively but only as a whole word', async () => {
        const shouting = makeMessage({ content: 'BADWORD!' });
        const embedded = makeMessage({ content: 'badwordsmith' });

        expect(await runAutoMod(shouting, DELETE_CONFIG)).toBe(true);
        expect(await runAutoMod(embedded, DELETE_CONFIG)).toBe(false);
    });

    test('deletes an invite link', async () => {
        const message = makeMessage({ content: 'join discord.gg/abc123' });

        expect(await runAutoMod(message, DELETE_CONFIG)).toBe(true);
    });

    test('deletes a message over the mention limit', async () => {
        const message = makeMessage({ mentions: 4 });

        expect(await runAutoMod(message, DELETE_CONFIG)).toBe(true);
    });

    test('leaves a clean message alone', async () => {
        const message = makeMessage({ content: 'perfectly fine message' });

        expect(await runAutoMod(message, DELETE_CONFIG)).toBe(false);
        expect(message.delete).not.toHaveBeenCalled();
    });

    test('exempts members who can moderate', async () => {
        const message = makeMessage({ content: 'badword', permissions: [PermissionFlagsBits.ManageMessages] });

        expect(await runAutoMod(message, DELETE_CONFIG)).toBe(false);
        expect(message.delete).not.toHaveBeenCalled();
    });

    // Edits go through with checkSpam: false — a burst of edits is not a message flood, but the
    // content filters must still apply to the edited text.
    describe('checkSpam: false (edited messages)', () => {
        test('does not count the message towards the spam filter', async () => {
            const config = { ...DELETE_CONFIG, automodBannedWords: false, automodInvites: false, automodMentions: false };

            for (let i = 0; i < 10; i++) {
                expect(await runAutoMod(makeMessage({ authorId: 'edit-spammer' }), config, { checkSpam: false })).toBe(false);
            }
        });

        test('still catches a banned word in the edited content', async () => {
            const message = makeMessage({ content: 'badword' });

            expect(await runAutoMod(message, DELETE_CONFIG, { checkSpam: false })).toBe(true);
        });
    });

    test('flags a flood of messages as spam when the spam filter runs', async () => {
        const config = { ...DELETE_CONFIG, automodBannedWords: false, automodInvites: false, automodMentions: false };

        const results = [];
        for (let i = 0; i < 5; i++) {
            results.push(await runAutoMod(makeMessage({ authorId: 'flooder' }), config));
        }

        // Threshold is 5 messages inside the window: the fifth trips it.
        expect(results).toEqual([false, false, false, false, true]);
    });
});
