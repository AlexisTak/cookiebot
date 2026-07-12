import { connectDB } from "@/lib/db";
import { fetchGuildChannels } from "@/lib/discord";
import Guild, { GuildDoc } from "@/lib/models/Guild";
import SettingsCard from "@/components/SettingsCard";
import SectionForm from "@/components/SectionForm";
import { ChannelField, TextField } from "@/components/Field";
import { updateWelcomeSettings } from "./actions";
import { requireGuildPage } from "@/lib/authorize";

const STYLES = {
  heading: "mb-6 text-2xl font-semibold text-[var(--text)]",
};

const TEXT_CHANNEL_TYPE = 0;

export default async function WelcomeSettingsPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  await requireGuildPage(guildId);
  await connectDB();

  const [guildDoc, channels] = await Promise.all([
    Guild.findOne({ guildId }).lean<GuildDoc>(),
    fetchGuildChannels(guildId),
  ]);

  const guild: Pick<
    GuildDoc,
    "welcomeChannelId" | "welcomeMessage" | "farewellChannelId" | "farewellMessage"
  > = guildDoc ?? {
    welcomeChannelId: null,
    welcomeMessage: null,
    farewellChannelId: null,
    farewellMessage: null,
  };
  const textChannels = channels.filter((c) => c.type === TEXT_CHANNEL_TYPE);

  return (
    <>
      <h1 className={STYLES.heading}>Bienvenue et au revoir</h1>
      <SectionForm action={updateWelcomeSettings.bind(null, guildId)}>
        <SettingsCard title="Bienvenue" description="Accueille les nouveaux membres à leur arrivée.">
          <ChannelField
            label="Salon de bienvenue"
            name="welcomeChannelId"
            defaultValue={guild.welcomeChannelId}
            channels={textChannels}
          />
          <TextField
            label="Message de bienvenue"
            description="Utilise {user} pour mentionner le nouveau membre."
            name="welcomeMessage"
            defaultValue={guild.welcomeMessage}
          />
        </SettingsCard>
        <SettingsCard title="Au revoir" description="Publie un message quand un membre s'en va.">
          <ChannelField
            label="Salon d'au revoir"
            name="farewellChannelId"
            defaultValue={guild.farewellChannelId}
            channels={textChannels}
          />
          <TextField
            label="Message d'au revoir"
            description="Utilise {user} pour désigner le membre parti."
            name="farewellMessage"
            defaultValue={guild.farewellMessage}
          />
        </SettingsCard>
      </SectionForm>
    </>
  );
}
