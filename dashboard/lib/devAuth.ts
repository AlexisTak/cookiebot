// Local-only escape hatch from the Discord OAuth flow, so the dashboard can be
// run without a reachable redirect URI, a CLIENT_SECRET or a SESSION_SECRET.
//
// Two independent conditions must hold: the flag AND a non-production
// NODE_ENV. Setting DEV_AUTH_BYPASS on a deployed instance therefore cannot
// open the dashboard to the world — a build would have to also be shipped with
// NODE_ENV unset, which `next build` never does.

export const DEV_ACCESS_TOKEN = "__dev_auth_bypass__";

export const DEV_SESSION = {
  userId: "0",
  accessToken: DEV_ACCESS_TOKEN,
  username: "Dev",
  avatar: null,
} as const;

let warned = false;

export function isDevAuthBypass(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  if (process.env.DEV_AUTH_BYPASS !== "true") return false;

  if (!warned) {
    warned = true;
    console.warn(
      "[dev-auth] DEV_AUTH_BYPASS is on: authentication is DISABLED and every guild " +
        "the bot is in is fully manageable. Local development only."
    );
  }
  return true;
}
