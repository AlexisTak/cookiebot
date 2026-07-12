import { connectDB } from "@/lib/db";
import { fetchGuildRoles } from "@/lib/discord";
import Guild, { GuildDoc } from "@/lib/models/Guild";
import SettingsCard from "@/components/SettingsCard";
import SectionForm from "@/components/SectionForm";
import { RoleField } from "@/components/Field";
import { updateModerationSettings } from "./actions";
import { requireGuildPage } from "@/lib/authorize";

const STYLES = {
  heading: "mb-6 text-2xl font-semibold text-[var(--text)]",
  stack: "flex flex-col gap-8 max-w-xl",
};

export default async function ModerationSettingsPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  await requireGuildPage(guildId);
  await connectDB();

  const [guildDoc, roles] = await Promise.all([
    Guild.findOne({ guildId }).lean<GuildDoc>(),
    fetchGuildRoles(guildId),
  ]);

  const assignableRoles = roles.filter((r) => r.id !== guildId && !r.managed);

  const guild: Pick<GuildDoc, "muteRoleId" | "autoroleId"> = guildDoc ?? {
    muteRoleId: null,
    autoroleId: null,
  };

  return (
    <>
      <h1 className={STYLES.heading}>Modération</h1>
      <div className={STYLES.stack}>
        <SectionForm action={updateModerationSettings.bind(null, guildId)}>
          <SettingsCard
            title="Rôle de mute"
            description="Rôle appliqué aux membres mute par les commandes de modération."
          >
            <RoleField
              name="muteRoleId"
              defaultValue={guild.muteRoleId}
              roles={roles}
            />
          </SettingsCard>
          <SettingsCard
            title="Autorôle"
            description="Rôle attribué automatiquement à chaque nouveau membre à son arrivée."
          >
            <RoleField
              name="autoroleId"
              defaultValue={guild.autoroleId}
              roles={assignableRoles}
            />
          </SettingsCard>
        </SectionForm>
      </div>
    </>
  );
}
