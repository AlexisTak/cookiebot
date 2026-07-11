jest.mock('../../models/GuildSchema', () => ({ findOneAndUpdate: jest.fn(), find: jest.fn() }));
jest.mock('../../utils/guildConfig', () => ({ updateGuildConfig: jest.fn() }));
jest.mock('../../utils/logger', () => ({ getLogChannel: jest.fn() }));
jest.mock('../../utils/embeds', () => ({ randomColor: () => 0 }));

const GuildSchema = require('../../models/GuildSchema');
const { getLogChannel } = require('../../utils/logger');
const { handleJoin } = require('../../utils/antiRaid');

const CONFIG = {
    antiRaidEnabled: true,
    antiRaidQuarantineRoleId: 'quarantine1',
    antiRaidJoinThreshold: 3,
    antiRaidJoinWindow: 10,
    antiRaidLocked: false,
};

// Each test uses its own guild id: the join tracker is a module-level Map, so a shared id would
// carry join counts over from the tests that ran before it.
function makeGuild(guildId) {
    const role = { id: 'quarantine1', position: 1 };
    const members = new Map();

    return {
        id: guildId,
        roles: { cache: { get: jest.fn().mockReturnValue(role) } },
        channels: { cache: { filter: () => ({ map: () => [] }) } },
        members: {
            me: { roles: { highest: { position: 10 } } },
            fetch: jest.fn((id) => Promise.resolve(members.get(id) ?? null)),
            cache: members,
        },
        _members: members,
    };
}

function makeMember(guild, id, { bot = false, staff = false } = {}) {
    const member = {
        id,
        guild,
        user: { id, bot, tag: `${id}#0001` },
        permissions: { has: () => staff },
        roles: { cache: { has: () => false }, add: jest.fn().mockResolvedValue({}) },
    };
    guild._members.set(id, member);
    return member;
}

describe('handleJoin auto-detection', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
        getLogChannel.mockResolvedValue(null);
        GuildSchema.findOneAndUpdate.mockResolvedValue({ antiRaidLocked: true });
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('lets joins below the threshold through', () => {
        const guild = makeGuild('under-threshold');

        expect(handleJoin(makeMember(guild, 'u1'), CONFIG)).toBe(false);
        expect(handleJoin(makeMember(guild, 'u2'), CONFIG)).toBe(false);
    });

    // The whole point of the feature: when a burst trips the threshold, the members who *made up*
    // that burst are the raid. Quarantining only the last one to walk in leaves the raid inside.
    test('quarantines everyone in the join window, not just the member who tripped it', async () => {
        const guild = makeGuild('raided');
        const raiders = [makeMember(guild, 'r1'), makeMember(guild, 'r2'), makeMember(guild, 'r3')];

        raiders.forEach(member => handleJoin(member, CONFIG));

        await jest.runAllTimersAsync();

        for (const raider of raiders) {
            expect(raider.roles.add).toHaveBeenCalledWith(
                expect.objectContaining({ id: 'quarantine1' }),
                expect.any(String)
            );
        }
    });

    test('never quarantines bots or staff caught in the burst', async () => {
        const guild = makeGuild('mixed-burst');
        const human = makeMember(guild, 'human');
        const bot = makeMember(guild, 'bot', { bot: true });
        const staff = makeMember(guild, 'staff', { staff: true });

        [human, bot, staff].forEach(member => handleJoin(member, CONFIG));

        await jest.runAllTimersAsync();

        expect(human.roles.add).toHaveBeenCalled();
        expect(bot.roles.add).not.toHaveBeenCalled();
        expect(staff.roles.add).not.toHaveBeenCalled();
    });

    test('quarantines new arrivals while a lockdown is already active', async () => {
        const guild = makeGuild('locked-guild');
        const latecomer = makeMember(guild, 'late');

        expect(handleJoin(latecomer, { ...CONFIG, antiRaidLocked: true })).toBe(true);

        await jest.runAllTimersAsync();
        expect(latecomer.roles.add).toHaveBeenCalled();
    });
});
