import { connectDB } from "@/lib/db";
import { fetchGuildChannels } from "@/lib/discord";
import Guild, { GuildDoc } from "@/lib/models/Guild";
import SettingsCard from "@/components/SettingsCard";
import SectionForm from "@/components/SectionForm";
import { ChannelField } from "@/components/Field";
import { updateTempVcSettings } from "./actions";
import { requireGuildPage } from "@/lib/authorize";

const STYLES = {
  heading: "mb-6 text-2xl font-semibold text-[var(--text)]",
  stack: "flex flex-col gap-8",
};

export default async function TempVcPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  await requireGuildPage(guildId);
  await connectDB();

  const [guildDoc, allChannels] = await Promise.all([
    Guild.findOne({ guildId }).lean<GuildDoc>(),
    fetchGuildChannels(guildId),
  ]);

  const guild: Pick<GuildDoc, "tempVcCategoryId"> = guildDoc ?? {
    tempVcCategoryId: null,
  };

  // Discord channel type 4 = GuildCategory
  const categories = allChannels.filter((c) => c.type === 4);

  return (
    <>
      <h1 className={STYLES.heading}>Salons vocaux temporaires</h1>
      <div className={STYLES.stack}>
        <SectionForm action={updateTempVcSettings.bind(null, guildId)}>
          <SettingsCard
            title="Catégorie de salons"
            description="Si vide, la catégorie du salon vocal actuel du membre est utilisée."
          >
            <ChannelField
              name="tempVcCategoryId"
              defaultValue={guild.tempVcCategoryId}
              channels={categories}
            />
          </SettingsCard>
        </SectionForm>
      </div>
    </>
  );
}
