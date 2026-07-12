import { connectDB } from "@/lib/db";
import { fetchGuildChannels, fetchGuildRoles } from "@/lib/discord";
import Guild, { GuildDoc } from "@/lib/models/Guild";
import SettingsCard from "@/components/SettingsCard";
import SectionForm from "@/components/SectionForm";
import { ChannelField, RoleField, TextField, ToggleField } from "@/components/Field";
import { updateAntiRaidSettings } from "./actions";
import { requireGuildPage } from "@/lib/authorize";

const STYLES = {
  heading: "mb-6 text-2xl font-semibold text-[var(--text)]",
  stack: "flex flex-col gap-8 max-w-xl",
  lockdownBadge: (locked: boolean) =>
    [
      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
      locked
        ? "bg-[var(--danger)]/10 text-[var(--danger)]"
        : "bg-[var(--bg-light)] text-[var(--text-muted)]",
    ].join(" "),
  lockdownRow: "flex items-center gap-3",
  lockdownLabel: "text-sm font-medium text-[var(--text)]",
  lockdownHint: "mt-1 text-sm text-[var(--text-muted)]",
};

const TEXT_CHANNEL_TYPE = 0;

type AntiRaidFields = Pick<
  GuildDoc,
  | "antiRaidEnabled"
  | "antiRaidQuarantineRoleId"
  | "antiRaidJoinThreshold"
  | "antiRaidJoinWindow"
  | "antiRaidAlertChannelId"
  | "antiRaidLocked"
  | "antiRaidLockedAt"
>;

export default async function AntiRaidPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  await requireGuildPage(guildId);
  await connectDB();

  const [guildDoc, channels, roles] = await Promise.all([
    Guild.findOne({ guildId }).lean<GuildDoc>(),
    fetchGuildChannels(guildId),
    fetchGuildRoles(guildId),
  ]);

  // guildDoc may predate these fields — default field-by-field rather than relying on
  // Mongoose schema defaults, which only apply to documents created after the field was added.
  const guild: AntiRaidFields = {
    antiRaidEnabled: guildDoc?.antiRaidEnabled ?? false,
    antiRaidQuarantineRoleId: guildDoc?.antiRaidQuarantineRoleId ?? null,
    antiRaidJoinThreshold: guildDoc?.antiRaidJoinThreshold ?? 10,
    antiRaidJoinWindow: guildDoc?.antiRaidJoinWindow ?? 10,
    antiRaidAlertChannelId: guildDoc?.antiRaidAlertChannelId ?? null,
    antiRaidLocked: guildDoc?.antiRaidLocked ?? false,
    antiRaidLockedAt: guildDoc?.antiRaidLockedAt ?? null,
  };

  const textChannels = channels.filter((c) => c.type === TEXT_CHANNEL_TYPE);
  // Exclude @everyone and bot-managed roles from the quarantine role picker.
  const assignableRoles = roles.filter((r) => r.id !== guildId && !r.managed);

  const lockedAt = guild.antiRaidLocked && guild.antiRaidLockedAt
    ? new Date(guild.antiRaidLockedAt).toLocaleString()
    : null;

  return (
    <>
      <h1 className={STYLES.heading}>Anti-raid</h1>
      <div className={STYLES.stack}>
        {/* Lockdown status — read-only, managed via /antiraid lock/unlock in Discord */}
        <SettingsCard
          title="État du confinement"
          description="Géré avec /antiraid lock et /antiraid unlock sur Discord."
        >
          <div className={STYLES.lockdownRow}>
            <span className={STYLES.lockdownLabel}>État actuel</span>
            <span className={STYLES.lockdownBadge(guild.antiRaidLocked)}>
              {guild.antiRaidLocked ? "🔒 LOCKED" : "🔓 Normal"}
            </span>
          </div>
          {lockedAt && (
            <p className={STYLES.lockdownHint}>Lockdown started {lockedAt}</p>
          )}
        </SettingsCard>

        <SectionForm action={updateAntiRaidSettings.bind(null, guildId)}>
          <SettingsCard
            title="Détection automatique"
            description="Confine automatiquement le serveur en cas de pic d'arrivées."
          >
            <ToggleField
              label="Activer la détection automatique des raids"
              description="Déclenche un confinement quand le seuil d'arrivées est dépassé dans la fenêtre configurée."
              name="antiRaidEnabled"
              defaultChecked={guild.antiRaidEnabled}
            />
          </SettingsCard>

          <SettingsCard
            title="Configuration de la quarantaine"
            description="Configure le rôle de mise à l'écart et le salon des alertes de confinement."
          >
            <RoleField
              label="Rôle de quarantaine"
              description="Configure-le avec /antiraid setrole pour que les permissions s'appliquent aussitôt."
              name="antiRaidQuarantineRoleId"
              defaultValue={guild.antiRaidQuarantineRoleId}
              roles={assignableRoles}
            />
            <ChannelField
              label="Salon d'alerte"
              description="À défaut, le salon de journalisation du serveur est utilisé."
              name="antiRaidAlertChannelId"
              defaultValue={guild.antiRaidAlertChannelId}
              channels={textChannels}
            />
          </SettingsCard>

          <SettingsCard
            title="Paliers"
            description="Combien d'arrivées, en combien de secondes, déclenchent un confinement automatique."
          >
            <TextField
              label="Seuil d'arrivées"
              description="Nombre d'arrivées dans la fenêtre de temps déclenchant un confinement."
              name="antiRaidJoinThreshold"
              defaultValue={String(guild.antiRaidJoinThreshold)}
            />
            <TextField
              label="Fenêtre (secondes)"
              description="La fenêtre de temps, en secondes, pour compter les arrivées. Par défaut : 10."
              name="antiRaidJoinWindow"
              defaultValue={String(guild.antiRaidJoinWindow)}
            />
          </SettingsCard>
        </SectionForm>
      </div>
    </>
  );
}
