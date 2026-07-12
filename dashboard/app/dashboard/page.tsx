import Link from "next/link";
import { redirect } from "next/navigation";
import { DiscordGuild, fetchBotGuildIds, fetchUserGuilds, hasManageGuild } from "@/lib/discord";
import { getSession } from "@/lib/session";
import DashboardTopbar from "@/components/DashboardTopbar";

const STYLES = {
  page: "flex flex-col flex-1 bg-[var(--bg-dark)] font-sans",
  main: "flex-1 px-8 py-12 max-w-5xl w-full mx-auto",
  heading: "display text-2xl text-[var(--text)]",
  subheading: "mt-1.5 text-sm text-[var(--text-muted)]",
  grid: "mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3",
  guildCard:
    "group flex items-center gap-3.5 rounded-2xl border border-[var(--border-muted)] bg-[var(--bg)] px-5 py-4 shadow-[var(--shadow-crumb)] transition-colors hover:border-[var(--primary)]",
  guildIcon: "h-10 w-10 shrink-0 rounded-full object-cover",
  guildIconFallback:
    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-base font-semibold text-[var(--on-primary)]",
  guildName: "truncate text-sm font-semibold text-[var(--text)]",
  guildHint:
    "mt-0.5 text-xs text-[var(--text-muted)] transition-colors group-hover:text-[var(--primary)]",
  empty:
    "mt-8 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-[var(--border)] px-8 py-16 text-center",
  emptyTitle: "display text-base text-[var(--text)]",
  emptyText: "max-w-sm text-sm leading-relaxed text-[var(--text-muted)]",
  emptyAction:
    "mt-2 rounded-lg bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--on-primary)] transition-opacity hover:opacity-90",
};

function guildIconUrl(guild: DiscordGuild): string | null {
  if (!guild.icon) return null;
  return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png`;
}

// An empty screen should hand you the next step, not just report the absence.
function botInviteUrl(): string {
  const params = new URLSearchParams({
    client_id: process.env.ClientID ?? "",
    scope: "bot applications.commands",
    permissions: "8",
  });
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export default async function DashboardPage() {
  const session = await getSession();
  if (!session.userId || !session.accessToken) {
    redirect("/");
  }

  let userGuilds: DiscordGuild[] = [];
  let botGuildIds: Set<string> = new Set();
  try {
    [userGuilds, botGuildIds] = await Promise.all([
      fetchUserGuilds(session.accessToken),
      fetchBotGuildIds(),
    ]);
  } catch {
    redirect("/api/auth/login");
  }

  const manageable = userGuilds.filter(
    (g) => hasManageGuild(g) && botGuildIds.has(g.id)
  );
  const inviteUrl = botInviteUrl();

  return (
    <div className={STYLES.page}>
      <DashboardTopbar
        userId={session.userId ?? ""}
        username={session.username ?? "Account"}
        avatar={session.avatar ?? null}
      />
      <main className={STYLES.main}>
        <h1 className={STYLES.heading}>Tes serveurs</h1>
        <p className={STYLES.subheading}>
          {manageable.length > 0
            ? "Choisis le serveur à configurer."
            : "Les serveurs où tu as la permission Gérer le serveur apparaîtront ici."}
        </p>

        {manageable.length === 0 ? (
          <div className={STYLES.empty}>
            <p className={STYLES.emptyTitle}>Le four est encore vide</p>
            <p className={STYLES.emptyText}>
              CookieBot n&apos;est présent sur aucun de tes serveurs. Invite-le sur
              un serveur où tu as la permission Gérer le serveur, puis recharge
              cette page.
            </p>
            <a href={inviteUrl} className={STYLES.emptyAction}>
              Inviter CookieBot
            </a>
          </div>
        ) : (
          <div className={STYLES.grid}>
            {manageable.map((g) => {
              const iconUrl = guildIconUrl(g);
              return (
                <Link
                  key={g.id}
                  href={`/dashboard/${g.id}`}
                  className={STYLES.guildCard}
                >
                  {iconUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={iconUrl} alt="" className={STYLES.guildIcon} />
                  ) : (
                    <span className={STYLES.guildIconFallback}>
                      {g.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className={`block ${STYLES.guildName}`}>{g.name}</span>
                    <span className={`block ${STYLES.guildHint}`}>Configurer</span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}