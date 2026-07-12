import { requireGuildPage } from "@/lib/authorize";
import { connectDB } from "@/lib/db";
import { fetchGuildChannels } from "@/lib/discord";
import Guild, { GuildDoc } from "@/lib/models/Guild";
import { Socials, SocialsDoc } from "@/lib/models/Socials";
import { getSession } from "@/lib/session";
import { SocialsForm } from "./SocialsForm";

const TEXT_CHANNEL_TYPE = 0;

export default async function SocialsPage({
  params,
}: {
  params: Promise<{ guildId: string }>;
}) {
  const { guildId } = await params;
  await requireGuildPage(guildId);
  await connectDB();

  const [accounts, cfg, session, channels] = await Promise.all([
    Socials.find({ guildId, disabled: { $ne: true } }).lean<SocialsDoc[]>(),
    Guild.findOne({ guildId }).lean<GuildDoc>(),
    getSession(),
    fetchGuildChannels(guildId),
  ]);

  const textChannels = channels
    .filter((c) => c.type === TEXT_CHANNEL_TYPE)
    .map((c) => ({ id: c.id, name: c.name }));

  const currentChannelId = cfg?.socials?.channelId || "";

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold mb-6">Notifications TikTok / Instagram</h1>
      <SocialsForm
        guildId={guildId}
        userId={session.userId || ""}
        accounts={accounts.map((a) => ({
          _id: a._id.toString(),
          platform: a.platform,
          username: a.username,
          lastPostId: a.lastPostId,
        }))}
        currentChannelId={currentChannelId}
        channels={textChannels}
      />
    </div>
  );
}
