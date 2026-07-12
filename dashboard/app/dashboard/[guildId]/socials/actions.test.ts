import { describe, it, expect, vi, beforeEach } from "vitest";

const { requireGuildAccess } = vi.hoisted(() => ({ requireGuildAccess: vi.fn() }));
const { connectDB } = vi.hoisted(() => ({ connectDB: vi.fn() }));
const { revalidatePath } = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
const { findOneAndUpdate } = vi.hoisted(() => ({ findOneAndUpdate: vi.fn() }));
const { deleteOne } = vi.hoisted(() => ({ deleteOne: vi.fn() }));

vi.mock("@/lib/authorize", () => ({ requireGuildAccess }));
vi.mock("@/lib/db", () => ({ connectDB }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/models/Socials", () => ({ Socials: { findOneAndUpdate, deleteOne } }));
vi.mock("@/lib/models/Guild", () => ({ default: { findOneAndUpdate } }));

import { addAccountAction, removeAccountAction, setChannelAction } from "./actions";

describe("addAccountAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireGuildAccess.mockResolvedValue(undefined);
    connectDB.mockResolvedValue(undefined);
  });

  it("inserts a social account after auth and db checks", async () => {
    findOneAndUpdate.mockResolvedValue({} as never);
    const fd = new FormData();
    fd.set("guildId", "g1");
    fd.set("platform", "tiktok");
    fd.set("username", "psg");
    fd.set("userId", "u1");
    await addAccountAction(fd);
    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { guildId: "g1", platform: "tiktok", username: "psg" },
      expect.objectContaining({ $setOnInsert: expect.any(Object) }),
      { upsert: true, new: true }
    );
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard/g1/socials");
  });
});

describe("removeAccountAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireGuildAccess.mockResolvedValue(undefined);
    connectDB.mockResolvedValue(undefined);
  });

  it("deletes the social account", async () => {
    deleteOne.mockResolvedValue({ deletedCount: 1 } as never);
    const fd = new FormData();
    fd.set("guildId", "g1");
    fd.set("platform", "tiktok");
    fd.set("username", "psg");
    await removeAccountAction(fd);
    expect(deleteOne).toHaveBeenCalledWith({ guildId: "g1", platform: "tiktok", username: "psg" });
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard/g1/socials");
  });
});

describe("setChannelAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireGuildAccess.mockResolvedValue(undefined);
    connectDB.mockResolvedValue(undefined);
  });

  it("updates the guild socials channel", async () => {
    const guildFindOneAndUpdate = vi.mocked((await import("@/lib/models/Guild")).default.findOneAndUpdate);
    guildFindOneAndUpdate.mockResolvedValue({} as never);
    const fd = new FormData();
    fd.set("guildId", "g1");
    fd.set("channelId", "c1");
    await setChannelAction(fd);
    expect(guildFindOneAndUpdate).toHaveBeenCalledWith(
      { guildId: "g1" },
      expect.objectContaining({ $set: expect.objectContaining({ "socials.channelId": "c1", "socials.enabled": true }) }),
      { upsert: true, new: true }
    );
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard/g1/socials");
  });
});
