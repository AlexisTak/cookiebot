# Economy invariants

`utils/economy.js` `updateBalance(userId, guildId, amount)` with a **negative** amount is a conditional atomic write: it returns `null` when the balance no longer covers the debit. A `null` return means **the money was not taken** — never treat it as a display detail and never reconstruct the balance by hand (`wallet.balance - bet`).

## Staking rule (any game with a bet)
Take the stake **up front**, never "debit only on a loss". A pre-read balance check is a TOCTOU: several games opened at once all pass it, every win pays out, and the losing debits fail silently once the balance is empty — that is money creation. `/gamble` (30s button window) and `/coinflip` had this bug; fixed 2026-07-12.

Pattern (as in `/blackjack`, now also `/gamble`, `/coinflip`):
- start: `const staked = await updateBalance(user, guild, -bet); if (!staked) return "not enough credits";`
- win: `+bet * 2` (stake returned with the winnings)
- loss: nothing — the stake is already gone
- tie/push: `+bet`
- game never resolves (collector timeout, cancel): `+bet` — otherwise the stake is confiscated

## Transfers between wallets
Debit first, then credit, and refund the debit if the credit fails (`/transfer`, `/shop`, PvP modes of `/coinflip` and `/rps`, `/blackjack` PvP). `/rob` checks the target's debit returned non-null before crediting the robber.

Cooldowns: `claimCooldown()` stamps and checks in one atomic write — do not read-then-write.
