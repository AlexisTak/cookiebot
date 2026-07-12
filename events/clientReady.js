const { ActivityType } = require('discord.js');
const GiveawaySchema = require('../models/GiveawaySchema');
const { endGiveaway, scheduleGiveawayEnd } = require('../slashCommands/utility/giveaway');
const { restorePunishments } = require('../utils/punishments');
const { restoreLockdowns } = require('../utils/antiRaid');
const PollSchema = require('../models/PollSchema');
const { closePoll } = require('../slashCommands/fun/poll');
const HeistSchema = require('../models/HeistSchema');
const { updateBalance } = require('../utils/economy');
const ReminderSchema = require('../models/ReminderSchema');
const { sendReminder, scheduleReminder } = require('../slashCommands/utility/remind');
const { checkBirthdays } = require('../utils/birthday');
const AfkSchema = require('../models/AfkSchema');
const { hydrateAfk } = require('../utils/afk');
const log = require('../utils/log');
const logger = log.scope('clientReady');
const giveawayLogger = log.scope('giveaway');
const pollLogger = log.scope('poll');
const remindLogger = log.scope('remind');
const heistLogger = log.scope('heist');
const birthdayLogger = log.scope('birthday');
const afkLogger = log.scope('afk');

module.exports = {
    name: 'clientReady',
    once: true,
    async execute(client) {
        logger.info(`Logged in as ${client.user.tag}`);

        // Init after READY so client.user.id is guaranteed populated and the gateway
        // is fully connected before Lavalink starts forwarding voice state.
        await client.lavalink.init({ id: client.user.id, username: client.user.username });

        const activityName = process.env.BOT_ACTIVITY_NAME;
        if (activityName) {
            const activityType = ActivityType[process.env.BOT_ACTIVITY_TYPE] ?? ActivityType.Watching;
            client.user.setPresence({
                activities: [{ name: activityName, type: activityType }],
            });
        }

        const active = await GiveawaySchema.find({ ended: false });
        for (const giveaway of active) {
            const remaining = giveaway.endsAt.getTime() - Date.now();
            if (remaining <= 0) {
                await endGiveaway(client, giveaway);
            } else {
                scheduleGiveawayEnd(client, giveaway, remaining);
            }
        }
        if (active.length) giveawayLogger.info(`Restored ${active.length} active giveaway(s).`);

        const activePolls = await PollSchema.find({ ended: false, endsAt: { $ne: null } });
        for (const poll of activePolls) {
            const remaining = poll.endsAt.getTime() - Date.now();
            if (remaining <= 0) {
                await closePoll(client, poll._id);
            } else {
                setTimeout(() => closePoll(client, poll._id), remaining);
            }
        }
        if (activePolls.length) pollLogger.info(`Restored ${activePolls.length} active timed poll(s).`);

        const activeReminders = await ReminderSchema.find({ sent: false });
        for (const reminder of activeReminders) {
            const remaining = reminder.remindAt.getTime() - Date.now();
            if (remaining <= 0) {
                await sendReminder(client, reminder);
            } else {
                scheduleReminder(client, reminder, remaining);
            }
        }
        if (activeReminders.length) remindLogger.info(`Restored ${activeReminders.length} active reminder(s).`);

        await cancelStaleHeists();
        await restorePunishments(client);
        await restoreLockdowns(client);
        await loadAfkCache();
        scheduleBirthdayCheck(client);

        const { startSocialsScheduler, stopSocialsScheduler } = require('../src/services/socials');
        startSocialsScheduler(client);
        client.on('shardDisconnect', () => stopSocialsScheduler());
    }
};

// messageCreate consults the in-memory AFK set before touching Mongo. Until it is filled, it
// answers "maybe" for everyone and every message falls back to a query, so fill it at boot.
async function loadAfkCache() {
    const entries = await AfkSchema.find({}).catch(err => {
        afkLogger.error('Failed to load AFK entries:', err);
        return null;
    });
    if (!entries) return;

    hydrateAfk(entries);
    if (entries.length) afkLogger.info(`Loaded ${entries.length} AFK member(s).`);
}

// Runs the birthday check once now (covers birthdays missed while offline), then re-aligns
// to fire once every local midnight.
function scheduleBirthdayCheck(client) {
    const runAndReschedule = async () => {
        await checkBirthdays(client).catch(err => birthdayLogger.error('Birthday check failed:', err));
        setTimeout(runAndReschedule, msUntilNextMidnight());
    };

    runAndReschedule();
}

function msUntilNextMidnight() {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    return nextMidnight.getTime() - now.getTime();
}

// Cancel any heists that were in-flight when the bot restarted and refund all entry fees.
// The in-memory setTimeout is lost on restart so these would never resolve otherwise.
async function cancelStaleHeists() {
    const stale = await HeistSchema.find({ finished: false }).catch(() => []);
    if (!stale.length) return;

    for (const heist of stale) {
        await HeistSchema.updateOne({ _id: heist._id }, { $set: { finished: true } });
        await Promise.allSettled(heist.members.map(m => updateBalance(m.userId, heist.guildId, heist.entryFee)));
    }
    heistLogger.info(`Cancelled ${stale.length} stale heist(s) and refunded entry fees.`);
}

