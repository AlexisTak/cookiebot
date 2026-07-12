import { connectDB } from "@/lib/db";
import { fetchGuildChannels } from "@/lib/discord";
import Guild, { GuildDoc } from "@/lib/models/Guild";
import SettingsCard from "@/components/SettingsCard";
import SectionForm from "@/components/SectionForm";
import { ChannelField, TextField, ToggleField } from "@/components/Field";
import { updateStarboardSettings } from "./actions";
import { requireGuildPage } from "@/lib/authorize";

const STYLES = {
  heading: "mb-6 text-2xl font-semibold text-[var(--text)]",
  stack: "flex flex-col gap-8 max-w-xl",
};

const TEXT_CHANNEL_TYPE = 0;

export default async function StarboardPage({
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

  const textChannels = channels.filter((c) => c.type === TEXT_CHANNEL_TYPE);

  const guild: Pick<
    GuildDoc,
    | "starboardEnabled"
    | "starboardChannelId"
    | "starboardEmoji"
    | "starboardThreshold"
    | "starboardIgnoreNsfw"
  > = guildDoc ?? {
    starboardEnabled: false,
    starboardChannelId: null,
    starboardEmoji: "⭐",
    starboardThreshold: 3,
    starboardIgnoreNsfw: true,
  };

  return (
    <>
      <h1 className={STYLES.heading}>Salon des favoris</h1>
      <div className={STYLES.stack}>
        <SectionForm action={updateStarboardSettings.bind(null, guildId)}>
          <SettingsCard
            title="Paramètres"
            description="Les messages étoilés atteignant le seuil sont republiés dans le salon des favoris."
          >
            <ToggleField
              label="Activer le salon des favoris"
              name="starboardEnabled"
              defaultChecked={guild.starboardEnabled}
            />
            <ChannelField
              label="Salon des favoris"
              description="Le salon où les messages étoilés seront republiés."
              name="starboardChannelId"
              defaultValue={guild.starboardChannelId}
              channels={textChannels}
            />
            <TextField
              label="Émoji d'étoile"
              description="L'émoji utilisé pour étoiler un message. Par défaut : ⭐"
              name="starboardEmoji"
              defaultValue={guild.starboardEmoji ?? "⭐"}
            />
            <TextField
              label="Palier"
              description="Nombre minimal de réactions étoile pour publier dans le salon des favoris."
              name="starboardThreshold"
              defaultValue={String(guild.starboardThreshold ?? 3)}
            />
            <ToggleField
              label="Ignorer les salons NSFW"
              description="Les messages des salons NSFW n'apparaîtront pas dans le salon des favoris."
              name="starboardIgnoreNsfw"
              defaultChecked={guild.starboardIgnoreNsfw ?? true}
            />
          </SettingsCard>
        </SectionForm>
      </div>
    </>
  );
}
