import { notFound, redirect } from "next/navigation";
import { ForbiddenError, requireGuildAccess } from "@/lib/authorize";
import { fetchUserGuilds } from "@/lib/discord";
import { getSession } from "@/lib/session";
import GuildNav from "@/components/GuildNav";
import DashboardTopbar from "@/components/DashboardTopbar";

const STYLES = {
  shell: "flex h-screen flex-col overflow-hidden bg-[var(--bg-dark)] font-sans",
  page: "flex flex-1 min-h-0",
  // Below md the fixed-width rail would crush the content column to a couple of
  // words per line, so the nav collapses into a disclosure above the content.
  sidebar:
    "hidden md:flex w-56 shrink-0 flex-col overflow-y-auto border-r border-[var(--border-muted)] px-4 pt-4 pb-6",
  main: "flex-1 overflow-y-auto px-5 pt-5 pb-10 md:px-10 md:pt-6",
  mainInner: "max-w-5xl",
  mobileNav:
    "md:hidden mb-6 rounded-xl border border-[var(--border-muted)] bg-[var(--bg)] px-4 py-3",
  mobileNavSummary:
    "cursor-pointer list-none text-sm font-semibold text-[var(--text)] marker:content-none",
  mobileNavBody: "pt-4",
};

function guildIconUrl(guildId: string, icon: string | null): string | null {
  if (!icon) return null;
  return `https://cdn.discordapp.com/icons/${guildId}/${icon}.png`;
}

export default async function GuildLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;

  try {
    await requireGuildAccess(guildId);
  } catch (err) {
    if (err instanceof ForbiddenError) {
      notFound();
    }
    console.error(`[guild layout] access check failed for guild ${guildId}:`, err);
    throw err;
  }

  const session = await getSession();
  if (!session.accessToken) {
    redirect("/");
  }

  const userGuilds = await fetchUserGuilds(session.accessToken);
  const guild = userGuilds.find((g) => g.id === guildId);
  const iconUrl = guild ? guildIconUrl(guild.id, guild.icon) : null;
  const initial = guild?.name?.charAt(0).toUpperCase() ?? "?";
  const username = session.username ?? "Account";

  return (
    <div className={STYLES.shell}>
      <DashboardTopbar
        userId={session.userId ?? ""}
        username={username}
        avatar={session.avatar ?? null}
        guild={{ name: guild?.name ?? "Server", iconUrl, initial }}
      />
      <div className={STYLES.page}>
        <aside className={STYLES.sidebar} aria-label="Sections">
          <GuildNav guildId={guildId} />
        </aside>
        <main className={STYLES.main}>
          <div className={STYLES.mainInner}>
            <details className={STYLES.mobileNav}>
              <summary className={STYLES.mobileNavSummary}>Sections</summary>
              <div className={STYLES.mobileNavBody}>
                <GuildNav guildId={guildId} />
              </div>
            </details>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
