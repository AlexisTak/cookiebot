const GuildSchema = require('../models/GuildSchema');

// messageCreate reads the guild config on every single message, and ensureGuildConfig is an
// upsert — i.e. a write — so an uncached read costs one write per message per guild. This cache
// holds a plain snapshot instead, refreshed at most every GUILD_CONFIG_CACHE_MS.
//
// Writes made through this module invalidate the entry immediately. Writes made elsewhere — the
// dashboard (separate process), or a direct GuildSchema call — are only picked up when the entry
// expires, which bounds how stale a dashboard change can look to the bot.
const GUILD_CONFIG_CACHE_MS = 30_000;
const cache = new Map();

function getGuildConfig(guildId) {
    return GuildSchema.findOne({ guildId });
}

// Ensures a config document exists for the guild and returns it, creating one with schema defaults if needed.
function ensureGuildConfig(guildId) {
    invalidateGuildConfig(guildId);
    return GuildSchema.findOneAndUpdate(
        { guildId },
        { $setOnInsert: { guildId } },
        { upsert: true, returnDocument: 'after' }
    );
}

// Upserts the given fields onto the guild's config document.
function updateGuildConfig(guildId, fields) {
    invalidateGuildConfig(guildId);
    return GuildSchema.findOneAndUpdate(
        { guildId },
        { $set: fields, $setOnInsert: { guildId } },
        { upsert: true }
    );
}

// Read-only snapshot of the guild config, for paths that run on every message. The returned object
// is shared between callers within the cache window: treat it as immutable and go through
// updateGuildConfig to change anything.
async function getCachedGuildConfig(guildId) {
    const cached = cache.get(guildId);
    if (cached && cached.expiresAt > Date.now()) return cached.config;

    const doc = await ensureGuildConfig(guildId);
    const config = doc?.toObject ? doc.toObject() : doc;
    cache.set(guildId, { config, expiresAt: Date.now() + GUILD_CONFIG_CACHE_MS });
    return config;
}

function invalidateGuildConfig(guildId) {
    cache.delete(guildId);
}

function clearGuildConfigCache() {
    cache.clear();
}

module.exports = {
    getGuildConfig,
    ensureGuildConfig,
    updateGuildConfig,
    getCachedGuildConfig,
    invalidateGuildConfig,
    clearGuildConfigCache,
    GUILD_CONFIG_CACHE_MS,
};
