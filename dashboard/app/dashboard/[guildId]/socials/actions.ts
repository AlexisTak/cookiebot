"use server";

import { revalidatePath } from "next/cache";
import { requireGuildAccess } from "@/lib/authorize";
import { connectDB } from "@/lib/db";
import { Socials } from "@/lib/models/Socials";
import Guild from "@/lib/models/Guild";

export async function addAccountAction(formData: FormData): Promise<void> {
  const guildId = formData.get("guildId") as string;
  const platform = formData.get("platform") as string;
  const username = ((formData.get("username") as string) || "").replace(/^@/, "").trim();
  const userId = formData.get("userId") as string;

  await requireGuildAccess(guildId);
  await connectDB();

  await Socials.findOneAndUpdate(
    { guildId, platform, username },
    { $setOnInsert: { createdAt: new Date(), createdBy: userId, lastPostId: "", disabled: false } },
    { upsert: true, new: true }
  );

  revalidatePath(`/dashboard/${guildId}/socials`);
}

export async function removeAccountAction(formData: FormData): Promise<void> {
  const guildId = formData.get("guildId") as string;
  const platform = formData.get("platform") as string;
  const username = ((formData.get("username") as string) || "").replace(/^@/, "").trim();

  await requireGuildAccess(guildId);
  await connectDB();

  await Socials.deleteOne({ guildId, platform, username });
  revalidatePath(`/dashboard/${guildId}/socials`);
}

export async function setChannelAction(formData: FormData): Promise<void> {
  const guildId = formData.get("guildId") as string;
  const channelId = formData.get("channelId") as string;

  await requireGuildAccess(guildId);
  await connectDB();

  await Guild.findOneAndUpdate(
    { guildId },
    { $set: { "socials.channelId": channelId, "socials.enabled": true } },
    { upsert: true, new: true }
  );

  revalidatePath(`/dashboard/${guildId}/socials`);
}
