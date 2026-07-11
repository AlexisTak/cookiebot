import { notFound } from "next/navigation";
import { fetchUserGuilds, hasManageGuild } from "@/lib/discord";
import { getSession } from "@/lib/session";

// Thrown only when the user is genuinely not authenticated or lacks Manage
// Guild — distinct from network/API errors, which should surface as real
// errors rather than a misleading 404.
export class ForbiddenError extends Error {}

// Verifies the current session user actually has Manage Guild on guildId.
// Never trust a guildId from the URL/form alone — always re-check here.
export async function requireGuildAccess(guildId: string): Promise<void> {
  const session = await getSession();
  if (!session.userId || !session.accessToken) {
    throw new ForbiddenError("Not authenticated");
  }

  const guilds = await fetchUserGuilds(session.accessToken);
  const guild = guilds.find((g) => g.id === guildId);

  if (!guild || !hasManageGuild(guild)) {
    throw new ForbiddenError("Missing Manage Guild permission for this server");
  }
}

// Page-side guard. The [guildId] layout runs the same check, but a layout does not gate its pages:
// Next renders both in parallel, so a page's queries run whatever the layout decides. Every guild
// page calls this before touching the database; a genuine error (Discord API down) still surfaces
// as an error rather than a misleading 404.
export async function requireGuildPage(guildId: string): Promise<void> {
  try {
    await requireGuildAccess(guildId);
  } catch (err) {
    if (err instanceof ForbiddenError) notFound();
    throw err;
  }
}