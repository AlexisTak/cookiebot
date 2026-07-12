import { getIronSession, IronSession, SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import { DEV_SESSION, isDevAuthBypass } from "@/lib/devAuth";

export interface SessionData {
  userId?: string;
  accessToken?: string;
  username?: string;
  avatar?: string | null;
}

// Stand-in for a logged-in session under DEV_AUTH_BYPASS. Reads no cookie and
// writes none, so save()/destroy() in the auth routes are no-ops.
function devSession(): IronSession<SessionData> {
  return {
    ...DEV_SESSION,
    save: async () => {},
    destroy: async () => {},
    updateConfig: () => {},
  } as IronSession<SessionData>;
}

function getSessionOptions(): SessionOptions {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must be set and at least 32 characters long");
  }

  return {
    password: process.env.SESSION_SECRET,
    cookieName: "dashboard_session",
    cookieOptions: {
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
    },
  };
}

export async function getSession(): Promise<IronSession<SessionData>> {
  if (isDevAuthBypass()) return devSession();
  return getIronSession<SessionData>(await cookies(), getSessionOptions());
}