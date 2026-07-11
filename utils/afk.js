// messageCreate checked the AFK collection on every message — once for the author, once per
// mentioned user — even though almost nobody is ever AFK. This keeps the set of AFK members in
// memory so those lookups only reach Mongo when someone actually is away.
//
// The bot is the only writer of AFK rows (no dashboard page), so the set can be authoritative.
// Before clientReady hydrates it, `hydrated` is false and mayBeAfk() answers "maybe" for everyone,
// which falls back to the database rather than silently dropping AFK status on boot.
const afk = new Set();
let hydrated = false;

const key = (guildId, userId) => `${guildId}:${userId}`;

function hydrateAfk(entries) {
    afk.clear();
    for (const { guildId, userId } of entries) afk.add(key(guildId, userId));
    hydrated = true;
}

// False only when we know for certain the user is not AFK.
function mayBeAfk(guildId, userId) {
    if (!hydrated) return true;
    return afk.has(key(guildId, userId));
}

function markAfk(guildId, userId) {
    afk.add(key(guildId, userId));
}

function clearAfk(guildId, userId) {
    afk.delete(key(guildId, userId));
}

function resetAfkCache() {
    afk.clear();
    hydrated = false;
}

module.exports = { hydrateAfk, mayBeAfk, markAfk, clearAfk, resetAfkCache };
