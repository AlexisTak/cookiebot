"use server";

import { requireGuildAccess } from "@/lib/authorize";
import { callBot } from "@/lib/botApi";
import { connectDB } from "@/lib/db";
import Giveaway from "@/lib/models/Giveaway";
import { revalidatePath } from "next/cache";

export async function endGiveaway(
  guildId: string,
  messageId: string
): Promise<{ error?: string }> {
  await requireGuildAccess(guildId);
  const error = await callBot("/internal/giveaway/end", { guildId, messageId });
  if (error) return { error };
  revalidatePath(`/dashboard/${guildId}/giveaways`);
  return {};
}

export async function rerollGiveaway(
  guildId: string,
  messageId: string
): Promise<{ error?: string }> {
  await requireGuildAccess(guildId);
  const error = await callBot("/internal/giveaway/reroll", { guildId, messageId });
  if (error) return { error };
  revalidatePath(`/dashboard/${guildId}/giveaways`);
  return {};
}

export async function deleteGiveaway(
  guildId: string,
  messageId: string
): Promise<{ error?: string }> {
  await requireGuildAccess(guildId);
  try {
    await connectDB();
    await Giveaway.findOneAndDelete({ guildId, messageId });
    revalidatePath(`/dashboard/${guildId}/giveaways`);
    return {};
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
