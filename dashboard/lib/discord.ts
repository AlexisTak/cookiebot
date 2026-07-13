import { DEV_ACCESS_TOKEN, isDevAuthBypass } from "@/lib/devAuth";

const API_BASE = "https://discord.com/api/v10";
const MANAGE_GUILD = 0x20;

export interface DiscordUser {
  id: string;
  username: string;
  avatar: string | null;
}

export interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  permissions: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export function getOAuthRedirectUri(): string {
  // Discord matches redirect_uri byte-for-byte against the registered list, so a
  // trailing slash in DASHBOARD_URL would yield "https://host//api/auth/callback"
  // and fail the login with "invalid redirect_uri".
  const baseUrl = requireEnv("DASHBOARD_URL").replace(/\/+$/, "");
  return `${baseUrl}/api/auth/callback`;
}

export function buildAuthorizeUrl(state: string, forceAccountPicker = false): string {
  const params = new URLSearchParams({
    client_id: requireEnv("ClientID"),
    redirect_uri: getOAuthRedirectUri(),
    response_type: "code",
    scope: "identify guilds",
    state,
  });
  // Discord silently reuses the browser's existing Discord session by default.
  // prompt=consent forces the account chooser/consent screen so the user can
  // pick a different Discord account instead of being auto-logged back in.
  if (forceAccountPicker) params.set("prompt", "consent");
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export async function exchangeCodeForToken(code: string): Promise<{ access_token: string }> {
  const body = new URLSearchParams({
    client_id: requireEnv("ClientID"),
    client_secret: requireEnv("CLIENT_SECRET"),
    grant_type: "authorization_code",
    code,
    redirect_uri: getOAuthRedirectUri(),
  });

  const res = await fetch(`${API_BASE}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!res.ok) {
    throw new Error(`Discord token exchange failed: ${res.status} ${await res.text()}`);
  }

  return res.json();
}

export async function fetchCurrentUser(accessToken: string): Promise<DiscordUser> {
  const res = await fetch(`${API_BASE}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`Failed to fetch Discord user: ${res.status}`);
  return res.json();
}

// Discord rate-limits /users/@me/guilds aggressively. The dashboard calls this
// on every guild-scoped page load and again on every server action (auth
// re-check), which can trip 429s within the same few seconds for one user.
// A short cache absorbs that burst without weakening the per-request
// Manage Guild check (the list is still refetched at least every 5s).
const userGuildsCache = new Map<string, { guilds: DiscordGuild[]; expiresAt: number }>();
export const USER_GUILDS_CACHE_MS = 5_000;

export async function fetchUserGuilds(accessToken: string): Promise<DiscordGuild[]> {
  // Under DEV_AUTH_BYPASS there is no OAuth token to call /users/@me/guilds
  // with, so the bot's own guild list stands in, with Manage Guild granted on
  // each entry. Every caller (page listing, layout, requireGuildAccess) then
  // works unchanged against a user who can manage exactly what the bot is in.
  if (accessToken === DEV_ACCESS_TOKEN && isDevAuthBypass()) {
    const guilds = await fetchBotGuilds();
    return guilds.map((g) => ({ ...g, permissions: String(MANAGE_GUILD) }));
  }

  const cached = userGuildsCache.get(accessToken);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.guilds;
  }

  const res = await fetch(`${API_BASE}/users/@me/guilds`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (res.status === 429) {
    // Rate limited — serve stale data if we have it rather than failing the request.
    if (cached) return cached.guilds;
    const body = await res.text();
    throw new Error(`Failed to fetch user guilds: 429 ${body}`);
  }

  if (!res.ok) {
    throw new Error(`Failed to fetch user guilds: ${res.status} ${await res.text()}`);
  }

  const guilds: DiscordGuild[] = await res.json();
  userGuildsCache.set(accessToken, { guilds, expiresAt: Date.now() + USER_GUILDS_CACHE_MS });
  return guilds;
}

export function hasManageGuild(guild: DiscordGuild): boolean {
  return (BigInt(guild.permissions) & BigInt(MANAGE_GUILD)) === BigInt(MANAGE_GUILD);
}

// Which guilds the bot is in changes rarely (an invite or a kick), but this is
// read on every guild page load — and under DEV_AUTH_BYPASS it also backs
// fetchUserGuilds, so it lands on the auth path of every page and every server
// action. Uncached, one navigation fires several identical calls and trips
// Discord's rate limit. Same shape as the caches above, with a longer TTL
// because membership is near-static.
let botGuildsCache: { guilds: DiscordGuild[]; expiresAt: number } | null = null;
let botGuildsInFlight: Promise<DiscordGuild[]> | null = null;
export const BOT_GUILDS_CACHE_MS = 30_000;
const BOT_GUILDS_MAX_RETRIES = 3;

// Discord answers 429 with the exact delay to wait, in seconds.
async function fetchBotGuildPage(after: string, attempt = 0): Promise<DiscordGuild[]> {
  const res = await fetch(
    `${API_BASE}/users/@me/guilds?limit=200${after ? `&after=${after}` : ""}`,
    { headers: { Authorization: `Bot ${requireEnv("Token")}` } }
  );

  if (res.status === 429) {
    const body = await res.text();
    if (attempt >= BOT_GUILDS_MAX_RETRIES) {
      throw new Error(`Failed to fetch bot guilds: 429 ${body}`);
    }
    const retryAfter = Number(JSON.parse(body)?.retry_after ?? 1);
    const waitMs = Math.min(Number.isFinite(retryAfter) ? retryAfter : 1, 5) * 1000;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return fetchBotGuildPage(after, attempt + 1);
  }

  if (!res.ok) throw new Error(`Failed to fetch bot guilds: ${res.status}`);
  return res.json();
}

async function loadBotGuilds(): Promise<DiscordGuild[]> {
  const guilds: DiscordGuild[] = [];
  let after = "";

  for (;;) {
    const page = await fetchBotGuildPage(after);
    if (page.length === 0) break;
    guilds.push(...page);
    after = page[page.length - 1].id;
    if (page.length < 200) break;
  }

  return guilds;
}

// Uses the bot token — server-only, never sent to the browser.
export async function fetchBotGuilds(): Promise<DiscordGuild[]> {
  if (botGuildsCache && botGuildsCache.expiresAt > Date.now()) {
    return botGuildsCache.guilds;
  }

  // The dashboard listing awaits fetchUserGuilds and fetchBotGuildIds in a
  // single Promise.all, and under DEV_AUTH_BYPASS both resolve to this call.
  // Without sharing the in-flight promise they would fire two identical
  // requests that cannot see each other's cache entry — a self-inflicted 429.
  if (botGuildsInFlight) return botGuildsInFlight;

  botGuildsInFlight = loadBotGuilds()
    .then((guilds) => {
      botGuildsCache = { guilds, expiresAt: Date.now() + BOT_GUILDS_CACHE_MS };
      return guilds;
    })
    .catch((err) => {
      // A stale list beats an error page; only fail when we have nothing.
      if (botGuildsCache) return botGuildsCache.guilds;
      throw err;
    })
    .finally(() => {
      botGuildsInFlight = null;
    });

  return botGuildsInFlight;
}

export async function fetchBotGuildIds(): Promise<Set<string>> {
  const guilds = await fetchBotGuilds();
  return new Set(guilds.map((g) => g.id));
}

export interface DiscordGuildDetail {
  id: string;
  name: string;
  icon: string | null;
  owner_id: string;
  approximate_member_count?: number;
  approximate_presence_count?: number;
}

const guildDetailCache = new Map<string, { guild: DiscordGuildDetail; expiresAt: number }>();

// with_counts is what makes Discord return the member/presence totals; without
// it there is no way to know how many members a guild has short of holding the
// privileged GuildMembers intent and a full member cache.
// Uses the bot token — server-only, never sent to the browser.
export async function fetchGuildDetail(guildId: string): Promise<DiscordGuildDetail> {
  const cached = guildDetailCache.get(guildId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.guild;
  }

  const res = await fetch(`${API_BASE}/guilds/${guildId}?with_counts=true`, {
    headers: { Authorization: `Bot ${requireEnv("Token")}` },
  });

  if (res.status === 429) {
    if (cached) return cached.guild;
    throw new Error(`Failed to fetch guild: 429 ${await res.text()}`);
  }

  if (!res.ok) throw new Error(`Failed to fetch guild: ${res.status}`);

  const guild: DiscordGuildDetail = await res.json();
  guildDetailCache.set(guildId, {
    guild,
    expiresAt: Date.now() + GUILD_RESOURCE_CACHE_MS,
  });
  return guild;
}

// A snowflake carries its own creation time: the top 42 bits are milliseconds
// since the Discord epoch. No network call needed.
//
// BigInt is not optional here — a snowflake is 64-bit and overflows
// Number.MAX_SAFE_INTEGER, so shifting it as a Number would silently corrupt
// the date. (Constructor form, not a `22n` literal: tsconfig targets < ES2020.)
const DISCORD_EPOCH = BigInt(1420070400000);
const TIMESTAMP_SHIFT = BigInt(22);

export function snowflakeToDate(id: string): Date {
  return new Date(Number((BigInt(id) >> TIMESTAMP_SHIFT) + DISCORD_EPOCH));
}

export interface DiscordChannel {
  id: string;
  name: string;
  type: number;
}

export interface DiscordRole {
  id: string;
  name: string;
  managed: boolean;
}

// Nearly every settings page fetches channels and/or roles for the same guild
// on every navigation. Rapid tab-switching can fire several of these within
// the same second and trip Discord's per-route rate limit, which previously
// surfaced as an uncaught error and the generic error boundary. A short cache
// (mirroring fetchUserGuilds above) absorbs that burst; 429s serve stale data
// if we have it instead of failing the request.
const guildChannelsCache = new Map<string, { channels: DiscordChannel[]; expiresAt: number }>();
const guildRolesCache = new Map<string, { roles: DiscordRole[]; expiresAt: number }>();
const GUILD_RESOURCE_CACHE_MS = 5_000;

// Uses the bot token — server-only, never sent to the browser.
export async function fetchGuildChannels(guildId: string): Promise<DiscordChannel[]> {
  const cached = guildChannelsCache.get(guildId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.channels;
  }

  const res = await fetch(`${API_BASE}/guilds/${guildId}/channels`, {
    headers: { Authorization: `Bot ${requireEnv("Token")}` },
  });

  if (res.status === 429) {
    if (cached) return cached.channels;
    const body = await res.text();
    throw new Error(`Failed to fetch guild channels: 429 ${body}`);
  }

  if (!res.ok) throw new Error(`Failed to fetch guild channels: ${res.status}`);

  const channels: DiscordChannel[] = await res.json();
  guildChannelsCache.set(guildId, { channels, expiresAt: Date.now() + GUILD_RESOURCE_CACHE_MS });
  return channels;
}

// Uses the bot token — server-only, never sent to the browser.
export async function fetchGuildRoles(guildId: string): Promise<DiscordRole[]> {
  const cached = guildRolesCache.get(guildId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.roles;
  }

  const res = await fetch(`${API_BASE}/guilds/${guildId}/roles`, {
    headers: { Authorization: `Bot ${requireEnv("Token")}` },
  });

  if (res.status === 429) {
    if (cached) return cached.roles;
    const body = await res.text();
    throw new Error(`Failed to fetch guild roles: 429 ${body}`);
  }

  if (!res.ok) throw new Error(`Failed to fetch guild roles: ${res.status}`);

  const roles: DiscordRole[] = await res.json();
  guildRolesCache.set(guildId, { roles, expiresAt: Date.now() + GUILD_RESOURCE_CACHE_MS });
  return roles;
}