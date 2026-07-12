import Link from "next/link";
import { requireGuildPage } from "@/lib/authorize";
import { connectDB } from "@/lib/db";
import {
  fetchGuildChannels,
  fetchGuildDetail,
  fetchGuildRoles,
  snowflakeToDate,
} from "@/lib/discord";
import { formatCount, getGuildStats } from "@/lib/guildStats";
import Guild, { GuildDoc } from "@/lib/models/Guild";
import Case, { CaseDoc } from "@/lib/models/Case";
import StatTile from "@/components/StatTile";

const STYLES = {
  heading: "text-2xl text-[var(--text)]",
  subheading: "mt-1.5 text-sm text-[var(--text-muted)]",
  section: "mt-9",
  sectionTitle:
    "mb-3 text-[0.6875rem] font-semibold uppercase tracking-[0.09em] text-[var(--text-muted)]",
  tiles: "grid grid-cols-2 gap-3 sm:grid-cols-4",
  card: "overflow-hidden rounded-2xl border border-[var(--border-muted)] bg-[var(--bg)]",
  featureRow:
    "flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-[var(--bg-light)]",
  featureName: "font-medium text-[var(--text)]",
  // State is never colour alone: the dot is doubled by the word next to it, so
  // a colourblind reader loses nothing.
  stateOn: "flex items-center gap-2 text-xs font-medium text-[var(--success)]",
  stateOff: "flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]",
  dotOn: "h-1.5 w-1.5 rounded-full bg-[var(--success)]",
  dotOff: "h-1.5 w-1.5 rounded-full bg-[var(--border)]",
  caseRow: "flex items-baseline gap-3 px-4 py-3 text-sm",
  caseId: "font-mono text-xs text-[var(--text-muted)]",
  caseType: "shrink-0 font-medium text-[var(--text)]",
  caseReason: "min-w-0 flex-1 truncate text-[var(--text-muted)]",
  caseDate: "shrink-0 text-xs text-[var(--text-muted)]",
  divider: "h-px bg-[var(--border-muted)]",
  empty: "px-4 py-6 text-center text-sm text-[var(--text-muted)]",
};

const CASE_TYPE_LABELS: Record<string, string> = {
  ban: "Bannissement",
  unban: "Débannissement",
  kick: "Expulsion",
  mute: "Mute",
  unmute: "Unmute",
  timeout: "Exclusion temporaire",
  warn: "Avertissement",
};

const dateFmt = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export default async function GuildOverviewPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  await requireGuildPage(guildId);
  await connectDB();

  const [detail, channels, roles, stats, guildDoc, recentCases] = await Promise.all([
    fetchGuildDetail(guildId),
    fetchGuildChannels(guildId),
    fetchGuildRoles(guildId),
    getGuildStats(guildId),
    Guild.findOne({ guildId }).lean<GuildDoc>(),
    Case.find({ guildId }).sort({ caseId: -1 }).limit(5).lean<CaseDoc[]>(),
  ]);

  const g = guildDoc;
  const features = [
    { name: "Journalisation", slug: "general", on: !!g?.logChannelId },
    { name: "Bienvenue", slug: "welcome", on: !!g?.welcomeChannelId },
    { name: "Auto-modération", slug: "automod", on: !!g?.automodEnabled },
    { name: "Anti-raid", slug: "anti-raid", on: !!g?.antiRaidEnabled },
    { name: "Niveaux", slug: "leveling", on: !!g?.levelingEnabled },
    { name: "Salon des favoris", slug: "starboard", on: !!g?.starboardEnabled },
    { name: "Tickets", slug: "tickets", on: !!g?.ticketCategoryId },
    { name: "Suggestions", slug: "suggestions", on: !!g?.suggestChannelId },
    { name: "Anniversaires", slug: "birthdays", on: !!g?.birthdayChannelId },
  ];
  const activeCount = features.filter((f) => f.on).length;

  return (
    <>
      <h1 className={STYLES.heading}>Vue d&apos;ensemble</h1>
      <p className={STYLES.subheading}>
        Créé le {dateFmt.format(snowflakeToDate(guildId))} · {channels.length} salons ·{" "}
        {roles.length} rôles
      </p>

      <section className={STYLES.section}>
        <h2 className={STYLES.sectionTitle}>Serveur</h2>
        <div className={STYLES.tiles}>
          <StatTile
            label="Membres"
            value={formatCount(detail.approximate_member_count ?? 0)}
          />
          <StatTile
            label="En ligne"
            value={formatCount(detail.approximate_presence_count ?? 0)}
          />
          <StatTile
            label="Membres suivis"
            value={formatCount(stats.trackedMembers)}
            hint="Niveaux"
            href={`/dashboard/${guildId}/leveling`}
          />
          <StatTile
            label="Pièces en circulation"
            value={formatCount(stats.totalCoins)}
            href={`/dashboard/${guildId}/economy`}
          />
        </div>
      </section>

      <section className={STYLES.section}>
        <h2 className={STYLES.sectionTitle}>À traiter</h2>
        <div className={STYLES.tiles}>
          <StatTile
            label="Tickets ouverts"
            value={formatCount(stats.openTickets)}
            href={`/dashboard/${guildId}/tickets`}
          />
          <StatTile
            label="Suggestions en attente"
            value={formatCount(stats.pendingSuggestions)}
            href={`/dashboard/${guildId}/suggestions`}
          />
          <StatTile
            label="Giveaways en cours"
            value={formatCount(stats.runningGiveaways)}
            href={`/dashboard/${guildId}/giveaways`}
          />
          <StatTile
            label="Avertissements"
            value={formatCount(stats.warnings)}
            href={`/dashboard/${guildId}/warnings`}
          />
        </div>
      </section>

      <section className={STYLES.section}>
        <h2 className={STYLES.sectionTitle}>
          Fonctionnalités · {activeCount} sur {features.length} actives
        </h2>
        <div className={STYLES.card}>
          {features.map((f, i) => (
            <div key={f.slug}>
              {i > 0 && <div className={STYLES.divider} />}
              <Link
                href={`/dashboard/${guildId}/${f.slug}`}
                className={STYLES.featureRow}
              >
                <span className={STYLES.featureName}>{f.name}</span>
                <span className={f.on ? STYLES.stateOn : STYLES.stateOff}>
                  <span
                    className={f.on ? STYLES.dotOn : STYLES.dotOff}
                    aria-hidden="true"
                  />
                  {f.on ? "Actif" : "Inactif"}
                </span>
              </Link>
            </div>
          ))}
        </div>
      </section>

      <section className={STYLES.section}>
        <h2 className={STYLES.sectionTitle}>
          Dernières sanctions · {formatCount(stats.cases)} au total
        </h2>
        <div className={STYLES.card}>
          {recentCases.length === 0 ? (
            <p className={STYLES.empty}>Aucune sanction sur ce serveur.</p>
          ) : (
            recentCases.map((c, i) => (
              <div key={c.caseId}>
                {i > 0 && <div className={STYLES.divider} />}
                <div className={STYLES.caseRow}>
                  <span className={STYLES.caseId}>#{c.caseId}</span>
                  <span className={STYLES.caseType}>
                    {CASE_TYPE_LABELS[c.type] ?? c.type}
                  </span>
                  <span className={STYLES.caseReason}>{c.reason}</span>
                  <span className={STYLES.caseDate}>{dateFmt.format(c.createdAt)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </>
  );
}
