import { connectDB } from "@/lib/db";
import { fetchGuildChannels, fetchGuildRoles } from "@/lib/discord";
import Guild, { GuildDoc } from "@/lib/models/Guild";
import SettingsCard from "@/components/SettingsCard";
import SectionForm from "@/components/SectionForm";
import { ChannelField, RoleField, TextField } from "@/components/Field";
import { updateBirthdaySettings } from "./actions";
import { requireGuildPage } from "@/lib/authorize";

const STYLES = {
  heading: "mb-6 text-2xl font-semibold text-[var(--text)]",
};

const TEXT_CHANNEL_TYPE = 0;
// Keep in sync with utils/birthday.js's DEFAULT_BIRTHDAY_MESSAGE.
const DEFAULT_BIRTHDAY_MESSAGE = "Happy Birthday {user}! You turn {age} today! 🎉";

export default async function BirthdaySettingsPage({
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

  const guild: Pick<GuildDoc, "birthdayChannelId" | "birthdayMessage" | "birthdayRoleId"> = guildDoc ?? {
    birthdayChannelId: null,
    birthdayMessage: null,
    birthdayRoleId: null,
  };
  const textChannels = channels.filter((c) => c.type === TEXT_CHANNEL_TYPE);
  const assignableRoles = roles.filter((r) => r.id !== guildId && !r.managed);

  return (
    <>
      <h1 className={STYLES.heading}>Anniversaires</h1>
      <SectionForm action={updateBirthdaySettings.bind(null, guildId)}>
        <SettingsCard
          title="Annonces d'anniversaire"
          description="Members set their birthday with /birthday set. Announcements post daily for anyone whose birthday matches."
        >
          <ChannelField
            label="Salon d'annonce"
            name="birthdayChannelId"
            defaultValue={guild.birthdayChannelId}
            channels={textChannels}
          />
          <TextField
            label="Message d'annonce"
            description="Prend en charge {user}, {server} et {age} (si l'année de naissance est renseignée)."
            name="birthdayMessage"
            defaultValue={guild.birthdayMessage ?? DEFAULT_BIRTHDAY_MESSAGE}
          />
          <RoleField
            label="Rôle d'anniversaire"
            description="Facultatif. Accordé pour la journée et retiré automatiquement le lendemain."
            name="birthdayRoleId"
            defaultValue={guild.birthdayRoleId}
            roles={assignableRoles}
          />
        </SettingsCard>
      </SectionForm>
    </>
  );
}
