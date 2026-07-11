// setTimeout keeps its delay in a 32-bit signed int: a delay past this limit overflows and the timer
// fires almost immediately. Long waits are re-armed in chunks of at most MAX_TIMEOUT_MS instead.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

// Runs `fn` after `delay` ms, however far away that is. Returns the timer for the *current* chunk,
// so callers holding it can cancel the next hop.
function scheduleIn(fn, delay) {
    if (delay > MAX_TIMEOUT_MS) {
        return setTimeout(() => scheduleIn(fn, delay - MAX_TIMEOUT_MS), MAX_TIMEOUT_MS);
    }
    return setTimeout(fn, Math.max(delay, 0));
}

module.exports = { scheduleIn, MAX_TIMEOUT_MS };
