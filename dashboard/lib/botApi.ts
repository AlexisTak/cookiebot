// The dashboard has no Discord gateway connection, so anything needing live Discord
// I/O (ending a giveaway, publishing a suggestion verdict) is POSTed to the bot's
// internal API. Shared by the giveaway and suggestion actions so the two cannot
// drift apart.

const BOT_URL = process.env.BOT_INTERNAL_URL ?? "http://bot:4000";

/**
 * Returns null on success, or a human-readable error string.
 *
 * Never throws: these run inside server actions whose callers render the message
 * back into the page.
 */
export async function callBot(path: string, body: object): Promise<string | null> {
  const secret = process.env.INTERNAL_API_SECRET;

  // Previously this fell back to an empty string, so a missing secret surfaced as a
  // bare "Bot returned 401" — which reads like a bug in the bot rather than an
  // unset variable. Name the actual problem.
  if (!secret) {
    return "INTERNAL_API_SECRET n'est pas configuré : le dashboard ne peut pas s'authentifier auprès du bot.";
  }

  try {
    const res = await fetch(`${BOT_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": secret,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });

    if (res.status === 401) {
      return "Le bot a rejeté le secret : INTERNAL_API_SECRET diffère entre le bot et le dashboard.";
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return `Le bot a répondu ${res.status}${text ? ` : ${text}` : ""}`;
    }

    return null;
  } catch (err) {
    // The usual cause is the bot binding 127.0.0.1 inside its own container, which
    // makes it unreachable at http://bot:4000 — see INTERNAL_API_HOST in compose.
    return `Bot injoignable à ${BOT_URL} : ${err instanceof Error ? err.message : String(err)}`;
  }
}
