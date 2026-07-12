import { connectDB } from "@/lib/db";
import Giveaway, { GiveawayDoc } from "@/lib/models/Giveaway";
import SettingsCard from "@/components/SettingsCard";
import { EndGiveawayButton, RerollGiveawayButton, DeleteGiveawayButton } from "./GiveawayActions";
import PageHeader from "@/components/PageHeader";
import { requireGuildPage } from "@/lib/authorize";

const STYLES = {
  heading: "mb-6 text-2xl font-semibold text-[var(--text)]",
  table: "text-sm",
  thead: "border-b border-[var(--border-muted)]",
  th: "pb-3 text-left text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]",
  thRight:
    "pb-3 text-right text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]",
  tr: "border-b border-[var(--border-muted)] last:border-0",
  td: "py-3 text-[var(--text)]",
  tdMuted: "py-3 text-[var(--text-muted)]",
  tdRight: "py-3 text-right text-[var(--text)]",
  badge: (ended: boolean) =>
    [
      "inline-block rounded px-1.5 py-0.5 text-xs font-semibold",
      ended
        ? "bg-[var(--bg-light)] text-[var(--text-muted)]"
        : "bg-[var(--warning)]/10 text-[var(--warning)]",
    ].join(" "),
  code: "rounded bg-[var(--bg-light)] px-1.5 py-0.5 text-xs font-mono",
  empty: "text-sm text-[var(--text-muted)]",
  actions: "flex items-center justify-end gap-1",
};

function formatDate(d: Date) {
  return new Date(d).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function jumpUrl(g: GiveawayDoc) {
  return `https://discord.com/channels/${g.guildId}/${g.channelId}/${g.messageId}`;
}

function GiveawayTable({
  guildId,
  rows,
  showActions,
}: {
  guildId: string;
  rows: GiveawayDoc[];
  showActions: "end" | "reroll" | false;
}) {
  if (rows.length === 0) return null;
  return (
      <table className={STYLES.table}>
        <thead className={STYLES.thead}>
          <tr>
            <th className={STYLES.th}>Lot</th>
            <th className={STYLES.th}>Participations</th>
            <th className={STYLES.th}>Gagnants</th>
            <th className={STYLES.th}>Organisateur</th>
            <th className={STYLES.thRight}>
              {showActions === "end" ? "Se termine" : "Terminé"}
            </th>
            {showActions && <th className={STYLES.th} />}
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.messageId} className={STYLES.tr}>
              <td className={STYLES.td}>
                <a
                  href={jumpUrl(g)}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                >
                  {g.prize}
                </a>
              </td>
              <td className={STYLES.tdMuted}>{g.entrants.length}</td>
              <td className={STYLES.tdMuted}>
                {g.ended
                  ? g.winners.length > 0
                    ? g.winners.map((id) => (
                        <span key={id} className={STYLES.code}>
                          {id}
                        </span>
                      ))
                    : "—"
                  : g.winnerCount}
              </td>
              <td className={STYLES.tdMuted}>
                <span className={STYLES.code}>{g.hostId}</span>
              </td>
              <td className={STYLES.tdRight}>{formatDate(g.endsAt)}</td>
              {showActions && (
                <td className="py-3 pl-3">
                  <div className={STYLES.actions}>
                    {showActions === "end" && (
                      <EndGiveawayButton guildId={guildId} messageId={g.messageId} />
                    )}
                    {showActions === "reroll" && (
                      <>
                        <RerollGiveawayButton guildId={guildId} messageId={g.messageId} />
                        <DeleteGiveawayButton guildId={guildId} messageId={g.messageId} />
                      </>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    );
}

export default async function GiveawaysPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  await requireGuildPage(guildId);
  await connectDB();

  const [giveaways, runningCount, totalCount] = await Promise.all([
    Giveaway.find({ guildId }).sort({ endsAt: -1 }).limit(50).lean<GiveawayDoc[]>(),
    // Counted rather than taken from the list above, which is capped at 50.
    Giveaway.countDocuments({ guildId, ended: false }),
    Giveaway.countDocuments({ guildId }),
  ]);

  const active = giveaways.filter((g) => !g.ended);
  const ended = giveaways.filter((g) => g.ended);

  return (
    <>
      <PageHeader
        title="Giveaways"
        meta={
          totalCount === 0
            ? "Aucun giveaway n'a encore été lancé."
            : `${runningCount} en cours · ${totalCount} au total`
        }
      />
      <div>
        <SettingsCard title="Actif" description="Clique sur Terminer pour en clore un plus tôt.">
          {active.length === 0 ? (
            <p className={STYLES.empty}>Aucun giveaway en cours.</p>
          ) : (
            <GiveawayTable guildId={guildId} rows={active} showActions="end" />
          )}
        </SettingsCard>
        <div className="mt-6">
          <SettingsCard
            title="Giveaways passés"
            description="Un nouveau tirage désigne d'autres gagnants parmi les participants d'origine."
          >
            {ended.length === 0 ? (
              <p className={STYLES.empty}>Aucun giveaway passé.</p>
            ) : (
              <GiveawayTable guildId={guildId} rows={ended} showActions="reroll" />
            )}
          </SettingsCard>
        </div>
      </div>
    </>
  );
}
