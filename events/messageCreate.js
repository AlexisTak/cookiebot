const LevelSchema = require('../models/LevelSchema');
const AfkSchema = require('../models/AfkSchema');
const { matchTrigger } = require('../utils/triggers');
const { mayBeAfk, clearAfk } = require('../utils/afk');
const { runAutoMod } = require('../utils/automod');
const { getCachedGuildConfig } = require('../utils/guildConfig');
const { updateBalance } = require('../utils/economy');
const { upsertWithRetry } = require('../utils/upsertRetry');
const log = require('../utils/log');
const logger = log.scope('messageCreate');
const triggerLogger = log.scope('trigger');

const xp_cooldown_ms = 60_000;

module.exports = {
    name: 'messageCreate',

    async execute(message) {
        if (message.author.bot) return;
        if (!message.guild) return;

        const { author, guild, channel } = message;

        let guildData;
        try {
            guildData = await getCachedGuildConfig(guild.id);
        } catch (error) {
            logger.error('Failed to load guild settings:', error);
        }

        // Auto-moderation — runs before triggers/leveling so a deleted message doesn't get processed further
        if (guildData?.automodEnabled) {
            const actioned = await runAutoMod(message, guildData);
            if (actioned) return;
        }

        // Trigger check
        try {
            const match = await matchTrigger(guild.id, message.content);
            if (match) {
                triggerLogger.info(`matched "${match.trigger}" in message: "${message.content}"`);
                await message.reply({ content: match.response, allowedMentions: { repliedUser: false } }).catch(err => triggerLogger.error('reply failed:', err));
            }
        } catch (error) {
            logger.error('Trigger check failed:', error);
        }

        // AFK return check — the cache answers "no" for everyone who isn't away, which is nearly
        // every message, so the collection is only queried for people who actually are AFK.
        try {
            const afkEntry = mayBeAfk(guild.id, author.id)
                ? await AfkSchema.findOne({ userId: author.id, guildId: guild.id })
                : null;
            if (afkEntry) {
                await AfkSchema.deleteOne({ userId: author.id, guildId: guild.id });
                clearAfk(guild.id, author.id);
                const awayMs = Date.now() - afkEntry.since.getTime();
                const awayMins = Math.floor(awayMs / 60_000);
                const awayHours = Math.floor(awayMins / 60);
                const timeAway = awayHours > 0
                    ? `${awayHours}h ${awayMins % 60}m`
                    : `${awayMins}m`;
                await message.reply({
                    content: `Bon retour, ${author} ! Tu étais AFK pendant **${timeAway}**.`,
                    allowedMentions: { users: [] },
                }).catch(() => {});
                return;
            }
        } catch (error) {
            logger.error('AFK return check failed:', error);
        }

        // AFK mention check
        if (message.mentions.users.size > 0) {
            for (const [id, mentionedUser] of message.mentions.users) {
                if (id === message.client.user.id || id === author.id) continue;
                if (!mayBeAfk(guild.id, id)) continue;
                try {
                    const mentionedAfk = await AfkSchema.findOne({ userId: id, guildId: guild.id });
                    if (mentionedAfk) {
                        const awayMs = Date.now() - mentionedAfk.since.getTime();
                        const awayMins = Math.floor(awayMs / 60_000);
                        const awayHours = Math.floor(awayMins / 60);
                        const timeAway = awayHours > 0
                            ? `${awayHours}h ${awayMins % 60}m`
                            : `${awayMins}m`;
                        await message.reply({
                            content: `**${mentionedUser.tag}** est actuellement AFK : **${mentionedAfk.reason}** (il y a ${timeAway})`,
                            allowedMentions: { users: [] },
                        }).catch(() => {});
                    }
                } catch (error) {
                    logger.error(`AFK mention check failed for ${id}:`, error);
                }
            }
        }

        try {
            if (!guildData?.levelingEnabled) return;

            const xpGained = Math.floor(Math.random() * 11) + 15;
            const cooldownCutoff = new Date(Date.now() - xp_cooldown_ms);

            // Atomic XP award — the lastXpAt filter ensures only the first of any concurrent messages wins.
            const userData = await upsertWithRetry(
                LevelSchema,
                {
                    userId: author.id,
                    guildId: guild.id,
                    $or: [{ lastXpAt: { $exists: false } }, { lastXpAt: { $lte: cooldownCutoff } }],
                },
                {
                    $inc: { xp: xpGained },
                    $set: { lastXpAt: new Date() },
                    $setOnInsert: { userId: author.id, guildId: guild.id },
                },
                { returnDocument: 'after' }
            );

            // When the cooldown filter doesn't match, upsert inserts a bare doc with a fresh lastXpAt.
            // Detect that case by checking if the write just happened (within 1s).
            if (!userData || Date.now() - userData.lastXpAt.getTime() > 1000) return;

            // Passive credit earnings — fires on the same cooldown as XP so it's never spammed.
            const creditsGained = Math.floor(Math.random() * 11) + 5; // 5–15 credits per message
            updateBalance(author.id, guild.id, creditsGained).catch(() => {});

            // Level formula: 100 * (level + 1)^2 XP needed to advance
            const xpNeeded = 100 * Math.pow(userData.level + 1, 2);

            if (userData.xp >= xpNeeded) {
                // Atomic level-up — guards against two concurrent writes both levelling up
                const levelled = await LevelSchema.findOneAndUpdate(
                    { userId: author.id, guildId: guild.id, xp: { $gte: xpNeeded } },
                    { $inc: { xp: -xpNeeded, level: 1 } },
                    { returnDocument: 'after' }
                );
                if (levelled) {
                    const announceChannel = guildData.levelUpChannelId
                        ? (guild.channels.cache.get(guildData.levelUpChannelId) ?? channel)
                        : channel;
                    await announceChannel.send(
                        `🎉 Congratulations ${author}! You leveled up to **Level ${levelled.level}**!`
                    ).catch(() => {});

                    const roleMapping = guildData.levelRoles?.find(lr => lr.level === levelled.level);
                    if (roleMapping) {
                        const role = guild.roles.cache.get(roleMapping.roleId);
                        if (role && message.member && !message.member.roles.cache.has(role.id)) {
                            await message.member.roles.add(role, `Reached level ${levelled.level}`).catch(() => {});
                        }
                    }
                }
            }
        } catch (error) {
            logger.error('Leveling error:', error);
        }
    },
};