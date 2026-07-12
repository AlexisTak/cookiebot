import Link from "next/link";
import { connectDB } from "@/lib/db";
import Warn, { WarnDoc } from "@/lib/models/Warn";
import SettingsCard from "@/components/SettingsCard";
import WarnSearch from "./WarnSearch";
import DeleteWarnButton from "./DeleteWarnButton";
import PageHeader from "@/components/PageHeader";
import { requireGuildPage } from "@/lib/authorize";

const STYLES = {
  heading: "mb-6 text-2xl font-semibold text-[var(--text)]",
  table: "text-sm",
  thead: "border-b border-[var(--border-muted)]",
  th: "pb-3 text-left text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]",
  thRight:
    "pb-3 text-right text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]",
  thSortable:
    "cursor-pointer select-none pb-3 text-left text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)] hover:text-[var(--text)]",
  tr: "border-b border-[var(--border-muted)] last:border-0",
  td: "py-3 text-[var(--text)]",
  tdMuted: "py-3 text-[var(--text-muted)]",
  tdRight: "py-3 text-right text-[var(--text)]",
  code: "rounded bg-[var(--bg-light)] px-1.5 py-0.5 text-xs",
  empty: "text-sm text-[var(--text-muted)]",
};

function formatDate(d: Date) {
  return new Date(d).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default async function WarningsPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<{ userId?: string; order?: string }>;
}) {
  const { guildId } = await params;
  await requireGuildPage(guildId);
  const { userId, order } = await searchParams;
  const sortAsc = order === "asc";
  await connectDB();

  const query: Record<string, unknown> = { guildId };
  if (userId?.trim()) query.userId = userId.trim();

  const [warns, totalWarns, warnedMembers] = await Promise.all([
    Warn.find(query)
      .sort({ createdAt: sortAsc ? 1 : -1 })
      .limit(50)
      .lean<WarnDoc[]>(),
    Warn.countDocuments({ guildId }),
    Warn.distinct("userId", { guildId }),
  ]);

  function toggleOrderHref() {
    const p = new URLSearchParams();
    if (userId?.trim()) p.set("userId", userId.trim());
    p.set("order", sortAsc ? "desc" : "asc");
    return `?${p.toString()}`;
  }

  return (
    <>
      <PageHeader
        title="Avertissements"
        meta={
          totalWarns === 0
            ? "Aucun avertissement sur ce serveur."
            : `${totalWarns} avertissement${totalWarns > 1 ? "s" : ""} · ${warnedMembers.length} membre${warnedMembers.length > 1 ? "s" : ""} concerné${warnedMembers.length > 1 ? "s" : ""}`
        }
      />
      <div>
        <SettingsCard
          title="Avertissements"
          description="Chaque avertissement donné, recherchable par identifiant de membre."
        >
          <WarnSearch defaultValue={userId ?? ""} order={order ?? "desc"} />
          {warns.length === 0 ? (
            <p className={STYLES.empty}>
              {userId
                ? `Aucun avertissement pour le membre ${userId}.`
                : "Aucun avertissement n'a encore été donné."}
            </p>
          ) : (
            <table className={STYLES.table}>
              <thead className={STYLES.thead}>
                <tr>
                  <th className={STYLES.th}>Membre</th>
                  <th className={STYLES.th}>Modérateur</th>
                  <th className={STYLES.th}>Raison</th>
                  <th className={STYLES.thSortable}>
                    <Link href={toggleOrderHref()}>
                      Date {sortAsc ? "↑" : "↓"}
                    </Link>
                  </th>
                  <th className={STYLES.th}></th>
                </tr>
              </thead>
              <tbody>
                {warns.map((w) => (
                  <tr key={String(w._id)} className={STYLES.tr}>
                    <td className={STYLES.td}>
                      <code className={STYLES.code}>{w.userId}</code>
                    </td>
                    <td className={STYLES.tdMuted}>
                      <code className={STYLES.code}>{w.moderatorId}</code>
                    </td>
                    <td className={STYLES.td}>{w.reason}</td>
                    <td className={STYLES.tdRight}>{formatDate(w.createdAt)}</td>
                    <td className="py-3 pl-3 text-right">
                      <DeleteWarnButton guildId={guildId} warnId={String(w._id)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SettingsCard>
      </div>
    </>
  );
}
