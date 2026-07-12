import { connectDB } from "@/lib/db";
import Case from "@/lib/models/Case";
import Economy from "@/lib/models/Economy";
import Giveaway from "@/lib/models/Giveaway";
import Level from "@/lib/models/Level";
import Suggestion from "@/lib/models/Suggestion";
import Ticket from "@/lib/models/Ticket";
import Warn from "@/lib/models/Warn";

export interface GuildStats {
  cases: number;
  warnings: number;
  openTickets: number;
  runningGiveaways: number;
  pendingSuggestions: number;
  trackedMembers: number;
  totalCoins: number;
}

// One round trip per collection, all in flight at once. Every count is scoped to
// the guild — none of these collections is per-guild on its own.
export async function getGuildStats(guildId: string): Promise<GuildStats> {
  await connectDB();

  const [
    cases,
    warnings,
    openTickets,
    runningGiveaways,
    pendingSuggestions,
    trackedMembers,
    coinsAgg,
  ] = await Promise.all([
    Case.countDocuments({ guildId }),
    Warn.countDocuments({ guildId }),
    Ticket.countDocuments({ guildId, status: "open" }),
    Giveaway.countDocuments({ guildId, ended: false }),
    Suggestion.countDocuments({ guildId, status: "pending" }),
    Level.countDocuments({ guildId }),
    Economy.aggregate<{ total: number }>([
      { $match: { guildId } },
      { $group: { _id: null, total: { $sum: "$balance" } } },
    ]),
  ]);

  return {
    cases,
    warnings,
    openTickets,
    runningGiveaways,
    pendingSuggestions,
    trackedMembers,
    totalCoins: coinsAgg[0]?.total ?? 0,
  };
}

// Compact French number formatting: 1 240, 12,4 k, 3,1 M. Long counts otherwise
// break the tile layout, and nobody needs the exact digit at that magnitude.
export function formatCount(n: number): string {
  if (n < 10_000) return new Intl.NumberFormat("fr-FR").format(n);
  return new Intl.NumberFormat("fr-FR", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
}
