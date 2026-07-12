import Link from "next/link";
import AccountMenu from "@/components/AccountMenu";
import ThemeToggle from "@/components/ThemeToggle";

const STYLES = {
  topbar:
    "flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-muted)] bg-[var(--bg)] px-4 py-3 sm:px-6",
  left: "flex min-w-0 items-center gap-3",
  right: "flex shrink-0 items-center gap-1",
  brand: "flex shrink-0 items-center gap-2 text-[var(--text)]",
  brandMark: "h-6 w-6 shrink-0 text-[var(--primary)]",
  // On a narrow screen the mark alone carries the brand; the guild name is the
  // information the user actually needs there.
  brandName: "display hidden text-[0.9375rem] tracking-tight sm:inline",
  separator: "hidden select-none text-[var(--border)] sm:inline",
  backLink:
    "hidden shrink-0 rounded-md text-sm font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)] sm:block",
  guildHeader: "flex min-w-0 items-center gap-2",
  guildIcon: "h-6 w-6 shrink-0 rounded-full object-cover",
  guildIconFallback:
    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-[0.625rem] font-semibold text-[var(--on-primary)]",
  guildName: "truncate text-sm font-semibold text-[var(--text)]",
};

// The wordmark: a pricked sablé, same docker holes as the section rules.
function SableMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth={1.6} />
      <circle cx="9" cy="9.5" r="1.15" fill="currentColor" />
      <circle cx="15" cy="10.5" r="1.15" fill="currentColor" />
      <circle cx="11" cy="15" r="1.15" fill="currentColor" />
    </svg>
  );
}

interface GuildContext {
  name: string;
  iconUrl: string | null;
  initial: string;
}

interface Props {
  userId: string;
  username: string;
  avatar: string | null;
  guild?: GuildContext;
}

export default function DashboardTopbar({ userId, username, avatar, guild }: Props) {
  return (
    <header className={STYLES.topbar}>
      <div className={STYLES.left}>
        <Link href="/dashboard" className={STYLES.brand}>
          <SableMark className={STYLES.brandMark} />
          <span className={STYLES.brandName}>CookieBot</span>
        </Link>

        {guild && (
          <>
            <span className={STYLES.separator} aria-hidden="true">
              /
            </span>
            <div className={STYLES.guildHeader}>
              {guild.iconUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={guild.iconUrl} alt="" className={STYLES.guildIcon} />
              ) : (
                <span className={STYLES.guildIconFallback}>{guild.initial}</span>
              )}
              <span className={STYLES.guildName}>{guild.name}</span>
            </div>
          </>
        )}
      </div>

      <div className={STYLES.right}>
        {guild && (
          <Link href="/dashboard" className={STYLES.backLink}>
            Changer de serveur
          </Link>
        )}
        <ThemeToggle />
        <AccountMenu userId={userId} username={username} avatar={avatar} />
      </div>
    </header>
  );
}
