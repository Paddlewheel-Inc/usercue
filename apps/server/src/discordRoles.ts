import { db } from "./db";
import { withinPlanLimit } from "./entitlements";
import { parsePermissions, setUserRoles, userRoleIds } from "./roles";
import { decryptSecret } from "./secret";
import { fetchIntegration } from "./transport";

const API = "https://discord.com/api/v10";
const SPACING_MS = 250;
const MAX_LINKS = 50;
export const DISCORD_ROLE_LINK_LIMIT = MAX_LINKS;

interface SyncConfig {
  token: string;
  guildId: string;
}

export interface SyncReport {
  at: number;
  ok: boolean;
  checked: number;
  updated: number;
  message: string;
}

const readConfig = db.query<{
  discord_bot_cipher: string;
  discord_guild_id: string;
  discord_role_sync: number;
}>("SELECT discord_bot_cipher, discord_guild_id, discord_role_sync FROM workspace WHERE id = 1");
const readLinks = db.query<{ discord_role_id: string; discord_name: string; role_id: number }>(
  "SELECT discord_role_id, discord_name, role_id FROM discord_role_links ORDER BY discord_name, discord_role_id",
);
const readRoles = db.query<{ id: number; key: string | null; permissions: string }>(
  "SELECT id, key, permissions FROM roles",
);
const discordSubject = db.query<{ subject: string }>(
  "SELECT subject FROM oauth_accounts WHERE provider = 'discord' AND user_id = ?",
);
const linkedMembers = db.query<{ user_id: number; subject: string }>(
  `SELECT a.user_id, a.subject FROM oauth_accounts a JOIN users u ON u.id = a.user_id
   WHERE a.provider = 'discord' AND u.suspended = 0
   ORDER BY a.user_id`,
);

let lastReport: SyncReport | null = null;
let syncing = false;

export const discordSyncReport = () => lastReport;
export const discordSyncRunning = () => syncing;

export async function discordSyncConfig(): Promise<SyncConfig | null> {
  const row = await readConfig.get();
  if (!row || row.discord_role_sync !== 1 || !row.discord_bot_cipher || !row.discord_guild_id) {
    return null;
  }
  try {
    return { token: decryptSecret(row.discord_bot_cipher), guildId: row.discord_guild_id };
  } catch {
    return null;
  }
}

export class DiscordApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const UNKNOWN_MEMBER = 10007;
const UNKNOWN_USER = 10013;

async function discord<T>(token: string, path: string): Promise<T | null> {
  const response = await fetchIntegration(`${API}${path}`, {
    headers: { Authorization: `Bot ${token}`, "User-Agent": "UserCue (role sync)" },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) {
    const body = (await response.json().catch(() => null)) as { code?: number } | null;
    if (body?.code === UNKNOWN_MEMBER || body?.code === UNKNOWN_USER) return null;
    throw new DiscordApiError(
      "Discord couldn't find that server. Check the server ID and that the bot is still in it.",
      404,
    );
  }
  if (response.status === 401) throw new DiscordApiError("Discord rejected the bot token.", 401);
  if (response.status === 403) {
    throw new DiscordApiError("The bot can't see that server. Invite it to the server first.", 403);
  }
  if (response.status === 429) throw new DiscordApiError("Discord asked us to slow down.", 429);
  if (!response.ok) throw new DiscordApiError(`Discord answered with ${response.status}.`, 502);
  return (await response.json()) as T;
}

export async function guildRoles(token: string, guildId: string) {
  const roles = await discord<
    {
      id: string;
      name: string;
      color: number;
      position: number;
      tags?: { bot_id?: string };
    }[]
  >(token, `/guilds/${guildId}/roles`);
  if (!roles) throw new DiscordApiError("Discord couldn't find that server.", 404);
  return roles
    .filter((role) => role.id !== guildId && !role.tags?.bot_id)
    .sort((a, b) => b.position - a.position)
    .map((role) => ({
      id: role.id,
      name: role.name,
      color: role.color ? `#${role.color.toString(16).padStart(6, "0")}` : null,
    }));
}

export async function roleLinks() {
  return (await readLinks.all()).map((row) => ({
    discordRoleId: row.discord_role_id,
    discordName: row.discord_name,
    roleId: row.role_id,
  }));
}

/** Gives a member the UserCue roles mapped to their Discord roles, and takes away mapped ones they lost. */
async function syncMember(config: SyncConfig, userId: number, subject: string) {
  const member = await discord<{ roles: string[] }>(
    config.token,
    `/guilds/${config.guildId}/members/${subject}`,
  );
  const links = await readLinks.all();
  const roles = await readRoles.all();
  const owner = new Set(roles.filter((role) => role.key === "owner").map((role) => role.id));
  const managed = new Set(links.map((link) => link.role_id).filter((id) => !owner.has(id)));
  const held = new Set(member?.roles ?? []);
  const wanted = new Set(
    links
      .filter((link) => held.has(link.discord_role_id) && managed.has(link.role_id))
      .map((link) => link.role_id),
  );
  const current = await userRoleIds(userId);
  const next = [...current.filter((id) => !managed.has(id)), ...wanted];
  const same = next.length === current.length && next.every((id) => current.includes(id));
  if (same) return false;

  const staff = (ids: number[]) =>
    ids.some((id) =>
      parsePermissions(roles.find((role) => role.id === id)?.permissions).includes("dashboard"),
    );
  const outcome = await withinPlanLimit("staffSeats", staff(next) && !staff(current) ? 1 : 0, () =>
    setUserRoles(userId, next),
  );
  return !("blocked" in outcome);
}

export async function syncDiscordMember(userId: number) {
  const config = await discordSyncConfig();
  if (!config) return false;
  const link = await discordSubject.get(userId);
  if (!link) return false;
  return syncMember(config, userId, link.subject);
}

export async function syncAllDiscordMembers(
  sleep: (ms: number) => Promise<void> = Bun.sleep,
): Promise<SyncReport | null> {
  if (syncing) return null;
  syncing = true;
  let checked = 0;
  let updated = 0;
  try {
    const config = await discordSyncConfig();
    if (!config) return null;
    for (const member of await linkedMembers.all()) {
      if (checked > 0) await sleep(SPACING_MS);
      if (await syncMember(config, member.user_id, member.subject)) updated += 1;
      checked += 1;
    }
    lastReport = { at: Math.floor(Date.now() / 1000), ok: true, checked, updated, message: "" };
  } catch (error) {
    lastReport = {
      at: Math.floor(Date.now() / 1000),
      ok: false,
      checked,
      updated,
      message: error instanceof Error ? error.message : "Role sync failed.",
    };
  } finally {
    syncing = false;
  }
  return lastReport;
}
