const TriggerSchema = require('../models/TriggerSchema');

// Triggers are read on every message. Without a cache that is one find() per message per guild,
// plus a RegExp recompiled for every trigger every time. Cached entries hold the compiled regexes.
//
// The dashboard edits triggers directly in Mongo, so the TTL — not invalidation — is what bounds
// how long a dashboard change takes to reach the bot. Bot-side writes invalidate immediately.
const TRIGGER_CACHE_MS = 30_000;
const cache = new Map();

// Word-boundary match that also works for non-ASCII text, with the trigger itself escaped so a
// trigger like "c++" is matched literally instead of blowing up as a regex.
function compile(trigger) {
    const escaped = trigger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu');
}

async function getTriggers(guildId) {
    const cached = cache.get(guildId);
    if (cached && cached.expiresAt > Date.now()) return cached.triggers;

    const docs = await TriggerSchema.find({ guildId });
    const triggers = docs.map(({ trigger, response }) => ({ trigger, response, regex: compile(trigger) }));

    cache.set(guildId, { triggers, expiresAt: Date.now() + TRIGGER_CACHE_MS });
    return triggers;
}

// First trigger whose word appears in `content`, or null.
async function matchTrigger(guildId, content) {
    const triggers = await getTriggers(guildId);
    return triggers.find(({ regex }) => regex.test(content)) ?? null;
}

function invalidateTriggers(guildId) {
    cache.delete(guildId);
}

function clearTriggerCache() {
    cache.clear();
}

module.exports = { matchTrigger, invalidateTriggers, clearTriggerCache, TRIGGER_CACHE_MS };
