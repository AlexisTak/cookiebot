import { model, models, Schema } from "mongoose";

export interface SocialsDoc {
  guildId: string;
  platform: "tiktok" | "instagram";
  username: string;
  lastPostId: string;
  lastCheckedAt: Date | null;
  disabled: boolean;
  createdAt: Date;
  createdBy: string;
}

const socialsSchema = new Schema<SocialsDoc>({
  guildId:       { type: String, required: true, index: true },
  platform:      { type: String, required: true, enum: ["tiktok", "instagram"] },
  username:      { type: String, required: true },
  lastPostId:    { type: String, default: "" },
  lastCheckedAt: { type: Date, default: null },
  disabled:      { type: Boolean, default: false },
  createdAt:     { type: Date, default: Date.now },
  createdBy:     { type: String, required: true },
});

socialsSchema.index({ guildId: 1, platform: 1, username: 1 }, { unique: true });

export const Socials = models.Socials || model<SocialsDoc>("Socials", socialsSchema);
