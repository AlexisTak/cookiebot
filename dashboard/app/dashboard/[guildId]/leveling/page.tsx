import { connectDB } from "@/lib/db";
import { fetchGuildChannels, fetchGuildRoles } from "@/lib/discord";
import Guild, { GuildDoc } from "@/lib/models/Guild";
import Level, { LevelDoc } from "@/lib/models/Level";
import SettingsCard from "@/components/SettingsCard";
import SectionForm from "@/components/SectionForm";
import { ChannelField, ToggleField } from "@/components/Field";
import PageHeader from "@/components/PageHeader";
import { formatCount } from "@/lib/guildStats";
import { updateLevelingSettings } from "./actions";
import LevelRolesForm from "./LevelRolesForm";
import { requireGuildPage } from "@/lib/authorize";

const STYLES = {
  heading: "mb-6 text-2xl font-semibold text-[var(--text)]",
  stack: "flex flex-col gap-8",
  table: "text-sm",
  thead: "border-b border-[var(--border-muted)]",
  th: "pb-3 text-left text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]",
  thRight: "pb-3 text-right text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]",
  tr: "border-b border-[var(--border-muted)] last:border-0",
  td: "py-3 text-[var(--text)]",
  tdRight: "py-3 text-right tabular-nums text-[var(--text)]",
  tdMuted: "py-3 text-[var(--text-muted)]",
  rank: "font-semibold text-[var(--text-muted)] w-8",
  medal: "text-base w-8",
  empty: "text-sm text-[var(--text-muted)]",
};

const MEDALS = ["🥇", "🥈", "🥉"];
const TEXT_CHANNEL_TYPE = 0;

function formatXp(n: number) {
  return n.toLocaleString("en-US");
}

export default async function LevelingPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  await requireGuildPage(guildId);
  await connectDB();

  const [guildDoc, channels, allRoles, top, trackedMembers] = await Promise.all([
    Guild.findOne({ guildId }).lean<GuildDoc>(),
    fetchGuildChannels(guildId),
    fetchGuildRoles(guildId),
    Level.find({ guildId }).sort({ level: -1, xp: -1 }).limit(20).lean<LevelDoc[]>(),
    Level.countDocuments({ guildId }),
  ]);

  const textChannels = channels.filter((c) => c.type === TEXT_CHANNEL_TYPE);
  const roles = allRoles.filter((r) => r.id !== guildId && !r.managed);

  const guild: Pick<GuildDoc, "levelingEnabled" | "levelUpChannelId" | "levelRoles"> = guildDoc ?? {
    levelingEnabled: false,
    levelUpChannelId: null,
    levelRoles: [],
  };

  return (
    <>
      <PageHeader
        title="Niveaux"
        meta={
          trackedMembers === 0
            ? "Aucun membre ne gagne encore d'XP."
            : `${formatCount(trackedMembers)} membre${trackedMembers > 1 ? "s" : ""} suivi${trackedMembers > 1 ? "s" : ""} · niveau max ${top[0]?.level ?? 0}`
        }
      />
      <div className={STYLES.stack}>
        <SectionForm action={updateLevelingSettings.bind(null, guildId)}>
          <SettingsCard title="Paramètres" description="Configure le système de niveaux XP de ce serveur.">
            <ToggleField
              label="Activer les niveaux"
              name="levelingEnabled"
              defaultChecked={guild.levelingEnabled}
            />
            <ChannelField
              label="Salon des passages de niveau"
              description="Où sont annoncés les passages de niveau. Laisse sur Aucun pour publier dans le salon où le membre a écrit."
              name="levelUpChannelId"
              defaultValue={guild.levelUpChannelId}
              channels={textChannels}
            />
          </SettingsCard>
        </SectionForm>
        <LevelRolesForm guildId={guildId} initial={guild.levelRoles} roles={roles} />
        <SettingsCard title="Classement" description="Top 20 par niveau et XP.">
          {top.length === 0 ? (
            <p className={STYLES.empty}>
              Personne n&apos;a encore gagné d&apos;XP. Les membres en gagnent en discutant.
            </p>
          ) : (
            <table className={STYLES.table}>
              <thead className={STYLES.thead}>
                <tr>
                  <th className={STYLES.th}>#</th>
                  <th className={STYLES.th}>Identifiant du membre</th>
                  <th className={STYLES.th}>Niveau</th>
                  <th className={STYLES.thRight}>XP</th>
                </tr>
              </thead>
              <tbody>
                {top.map((entry, i) => (
                  <tr key={entry.userId} className={STYLES.tr}>
                    <td className={STYLES.td}>
                      <span className={i < 3 ? STYLES.medal : STYLES.rank}>
                        {i < 3 ? MEDALS[i] : `#${i + 1}`}
                      </span>
                    </td>
                    <td className={STYLES.td}>
                      <code className="rounded bg-[var(--bg-light)] px-1.5 py-0.5 text-xs">
                        {entry.userId}
                      </code>
                    </td>
                    <td className={STYLES.tdMuted}>⭐ {entry.level}</td>
                    <td className={STYLES.tdRight}>{formatXp(entry.xp)}</td>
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
