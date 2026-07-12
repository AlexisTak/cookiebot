import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

describe("dev auth bypass", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn());
    vi.spyOn(console, "warn").mockImplementation(() => {});
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    process.env = originalEnv;
  });

  describe("isDevAuthBypass", () => {
    it("is off when DEV_AUTH_BYPASS is unset", async () => {
      delete process.env.DEV_AUTH_BYPASS;
      vi.stubEnv("NODE_ENV", "development");
      const { isDevAuthBypass } = await import("@/lib/devAuth");
      expect(isDevAuthBypass()).toBe(false);
    });

    it("is off for any value other than the exact string 'true'", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "1";
      const { isDevAuthBypass } = await import("@/lib/devAuth");
      expect(isDevAuthBypass()).toBe(false);
    });

    it("is on in development when the flag is set", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "true";
      const { isDevAuthBypass } = await import("@/lib/devAuth");
      expect(isDevAuthBypass()).toBe(true);
    });

    it("stays off in production even when the flag is set", async () => {
      vi.stubEnv("NODE_ENV", "production");
      process.env.DEV_AUTH_BYPASS = "true";
      const { isDevAuthBypass } = await import("@/lib/devAuth");
      expect(isDevAuthBypass()).toBe(false);
    });
  });

  describe("fetchUserGuilds under bypass", () => {
    it("returns the bot's guilds with Manage Guild granted", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "true";
      process.env.Token = "bot-token";

      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse([{ id: "111", name: "Guild A", icon: "abc", permissions: "0" }])
      );

      const { fetchUserGuilds, hasManageGuild } = await import("@/lib/discord");
      const { DEV_ACCESS_TOKEN } = await import("@/lib/devAuth");
      const guilds = await fetchUserGuilds(DEV_ACCESS_TOKEN);

      expect(guilds).toHaveLength(1);
      expect(guilds[0].name).toBe("Guild A");
      expect(hasManageGuild(guilds[0])).toBe(true);

      // Called with the bot token, not a Bearer token.
      const [, init] = vi.mocked(fetch).mock.calls[0];
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bot bot-token");
    });

    it("caches the bot guild list across the repeated auth checks of one page load", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "true";
      process.env.Token = "bot-token";

      vi.mocked(fetch).mockResolvedValue(
        jsonResponse([{ id: "111", name: "Guild A", icon: null, permissions: "0" }])
      );

      const { fetchUserGuilds } = await import("@/lib/discord");
      const { DEV_ACCESS_TOKEN } = await import("@/lib/devAuth");

      // The layout, the page and each server action all re-check access.
      await fetchUserGuilds(DEV_ACCESS_TOKEN);
      await fetchUserGuilds(DEV_ACCESS_TOKEN);
      await fetchUserGuilds(DEV_ACCESS_TOKEN);

      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    });

    it("fires a single request when two callers ask concurrently", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "true";
      process.env.Token = "bot-token";

      vi.mocked(fetch).mockResolvedValue(
        jsonResponse([{ id: "111", name: "Guild A", icon: null, permissions: "0" }])
      );

      const { fetchUserGuilds, fetchBotGuildIds } = await import("@/lib/discord");
      const { DEV_ACCESS_TOKEN } = await import("@/lib/devAuth");

      // Exactly what app/dashboard/page.tsx does in its Promise.all.
      await Promise.all([fetchUserGuilds(DEV_ACCESS_TOKEN), fetchBotGuildIds()]);

      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    });

    it("waits out a 429 with a cold cache instead of failing the page", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "true";
      process.env.Token = "bot-token";

      vi.mocked(fetch)
        .mockResolvedValueOnce(jsonResponse({ retry_after: 0.01 }, 429))
        .mockResolvedValueOnce(
          jsonResponse([{ id: "111", name: "Guild A", icon: null, permissions: "0" }])
        );

      const { fetchBotGuilds } = await import("@/lib/discord");
      const guilds = await fetchBotGuilds();

      expect(guilds).toHaveLength(1);
      expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2);
    });

    it("serves the stale guild list when Discord rate-limits the bot token", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "true";
      process.env.Token = "bot-token";

      const { fetchBotGuilds, BOT_GUILDS_CACHE_MS } = await import("@/lib/discord");

      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse([{ id: "111", name: "Guild A", icon: null, permissions: "0" }])
      );
      await fetchBotGuilds();

      // Expire the cache, then have Discord answer 429 to every retry.
      const realNow = Date.now();
      vi.spyOn(Date, "now").mockReturnValue(realNow + BOT_GUILDS_CACHE_MS + 1);
      vi.mocked(fetch).mockResolvedValue(jsonResponse({ retry_after: 0.01 }, 429));

      const guilds = await fetchBotGuilds();
      expect(guilds).toHaveLength(1);
      expect(guilds[0].id).toBe("111");
    });

    it("still hits the OAuth endpoint for a real access token", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "true";

      vi.mocked(fetch).mockResolvedValueOnce(jsonResponse([]));

      const { fetchUserGuilds } = await import("@/lib/discord");
      await fetchUserGuilds("a-real-token");

      const [, init] = vi.mocked(fetch).mock.calls[0];
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer a-real-token");
    });

    it("does not honour the dev token when the bypass is off", async () => {
      vi.stubEnv("NODE_ENV", "development");
      delete process.env.DEV_AUTH_BYPASS;

      vi.mocked(fetch).mockResolvedValueOnce(jsonResponse([]));

      const { fetchUserGuilds } = await import("@/lib/discord");
      const { DEV_ACCESS_TOKEN } = await import("@/lib/devAuth");
      await fetchUserGuilds(DEV_ACCESS_TOKEN);

      const [, init] = vi.mocked(fetch).mock.calls[0];
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        `Bearer ${DEV_ACCESS_TOKEN}`
      );
    });
  });

  describe("getSession under bypass", () => {
    it("returns a fake session without reading a cookie or SESSION_SECRET", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "true";
      delete process.env.SESSION_SECRET;

      const cookies = vi.fn();
      vi.doMock("next/headers", () => ({ cookies }));

      const { getSession } = await import("@/lib/session");
      const { DEV_ACCESS_TOKEN } = await import("@/lib/devAuth");
      const session = await getSession();

      expect(session.userId).toBe("0");
      expect(session.accessToken).toBe(DEV_ACCESS_TOKEN);
      expect(cookies).not.toHaveBeenCalled();
      await expect(session.save()).resolves.toBeUndefined();
    });

    it("grants requireGuildAccess on a guild the bot is in", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "true";
      process.env.Token = "bot-token";

      vi.doMock("next/headers", () => ({ cookies: vi.fn() }));
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse([{ id: "111", name: "Guild A", icon: null, permissions: "0" }])
      );

      const { requireGuildAccess } = await import("@/lib/authorize");
      await expect(requireGuildAccess("111")).resolves.toBeUndefined();
    });

    it("still denies a guild the bot is not in", async () => {
      vi.stubEnv("NODE_ENV", "development");
      process.env.DEV_AUTH_BYPASS = "true";
      process.env.Token = "bot-token";

      vi.doMock("next/headers", () => ({ cookies: vi.fn() }));
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse([{ id: "111", name: "Guild A", icon: null, permissions: "0" }])
      );

      const { requireGuildAccess } = await import("@/lib/authorize");
      const { ForbiddenError } = await import("@/lib/authorize");
      await expect(requireGuildAccess("999")).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});
