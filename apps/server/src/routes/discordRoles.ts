import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import {
  DISCORD_ROLE_LINK_LIMIT,
  DiscordApiError,
  discordSyncConfig,
  discordSyncReport,
  discordSyncRunning,
  guildRoles,
  roleLinks,
  syncAllDiscordMembers,
} from "../discordRoles";
import { type AppEnv, rateLimit, requirePermission } from "../middleware";
import { parsePermissions } from "../roles";
import { decryptSecret, encryptSecret, hashSecret } from "../secret";

const readConfig = db.query<{
  discord_bot_cipher: string;
  discord_bot_hash: string;
  discord_guild_id: string;
  discord_role_sync: number;
}>(
  "SELECT discord_bot_cipher, discord_bot_hash, discord_guild_id, discord_role_sync FROM workspace WHERE id = 1",
);
const ensureRow = db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING");
const writeToken = db.query(
  "UPDATE workspace SET discord_bot_cipher = ?, discord_bot_hash = ? WHERE id = 1",
);
const writeGuild = db.query("UPDATE workspace SET discord_guild_id = ? WHERE id = 1");
const writeEnabled = db.query("UPDATE workspace SET discord_role_sync = ? WHERE id = 1");
const clearLinks = db.query("DELETE FROM discord_role_links");
const insertLink = db.query(
  "INSERT INTO discord_role_links (discord_role_id, discord_name, role_id) VALUES (?, ?, ?)",
);
const mappableRoles = db.query<{ id: number; name: string }>(
  "SELECT id, name FROM roles WHERE key IS DISTINCT FROM 'owner' ORDER BY position, id",
);
const rolePermissions = db.query<{ id: number; permissions: string }>(
  "SELECT id, permissions FROM roles",
);
const countLinked = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM oauth_accounts WHERE provider = 'discord'",
);

/** Small servers finish within this wait. Larger ones keep syncing in the background. */
const SYNC_WAIT_MS = 5000;

const snowflake = v.pipe(v.string(), v.trim(), v.regex(/^\d{17,20}$/, "Use the numeric ID."));

async function snapshot() {
  const row = await readConfig.get();
  return {
    tokenSet: Boolean(row?.discord_bot_cipher),
    tokenHint: row?.discord_bot_hash ? row.discord_bot_hash.slice(0, 12) : null,
    guildId: row?.discord_guild_id ?? "",
    enabled: row?.discord_role_sync === 1,
    links: await roleLinks(),
    roles: await mappableRoles.all(),
    linkedPeople: (await countLinked.get())?.n ?? 0,
    lastSync: discordSyncReport(),
    syncing: discordSyncRunning(),
  };
}

async function credentials() {
  const row = await readConfig.get();
  if (!row?.discord_bot_cipher || !row.discord_guild_id) return null;
  return { token: decryptSecret(row.discord_bot_cipher), guildId: row.discord_guild_id };
}

export const discordRoles = new Hono<AppEnv>()
  .use(requirePermission("manage_settings"))
  .use(requirePermission("manage_roles"))
  .get("/", async (c) => c.json(await snapshot()))

  .put(
    "/",
    vValidator(
      "json",
      v.object({
        botToken: v.optional(
          v.nullable(v.pipe(v.string(), v.trim(), v.minLength(20), v.maxLength(200))),
        ),
        guildId: v.optional(v.union([v.literal(""), snowflake])),
        enabled: v.optional(v.boolean()),
      }),
    ),
    async (c) => {
      const body = c.req.valid("json");
      await ensureRow.run();
      if (body.botToken !== undefined) {
        await writeToken.run(
          body.botToken ? encryptSecret(body.botToken) : "",
          body.botToken ? hashSecret(body.botToken) : "",
        );
      }
      if (body.guildId !== undefined) {
        const previous = (await readConfig.get())?.discord_guild_id ?? "";
        await writeGuild.run(body.guildId);
        if (previous && body.guildId !== previous) await clearLinks.run();
      }
      const row = await readConfig.get();
      const ready = Boolean(row?.discord_bot_cipher && row.discord_guild_id);
      if (body.enabled && !ready) {
        return c.json(
          { error: "Add a bot token and a server ID before turning on role sync." },
          400,
        );
      }
      if (body.enabled !== undefined || !ready)
        await writeEnabled.run(body.enabled && ready ? 1 : 0);
      await recordAudit(c, "settings.updated", "Changed Discord role sync");
      return c.json(await snapshot());
    },
  )

  .get("/guild", rateLimit(10, 60), async (c) => {
    const config = await credentials();
    if (!config) return c.json({ error: "Add a bot token and a server ID first." }, 400);
    try {
      return c.json({ roles: await guildRoles(config.token, config.guildId) });
    } catch (error) {
      const message = error instanceof DiscordApiError ? error.message : "Couldn't reach Discord.";
      return c.json({ error: message }, 502);
    }
  })

  .put(
    "/links",
    vValidator(
      "json",
      v.object({
        links: v.pipe(
          v.array(
            v.object({
              discordRoleId: snowflake,
              discordName: v.pipe(v.string(), v.trim(), v.maxLength(100)),
              roleId: v.pipe(v.number(), v.integer(), v.minValue(1)),
            }),
          ),
          v.maxLength(DISCORD_ROLE_LINK_LIMIT),
        ),
      }),
    ),
    async (c) => {
      const { links } = c.req.valid("json");
      const allowed = new Set((await mappableRoles.all()).map((role) => role.id));
      if (links.some((link) => !allowed.has(link.roleId))) {
        return c.json({ error: "Pick a role that exists. The owner role can't be synced." }, 400);
      }
      if (new Set(links.map((link) => link.discordRoleId)).size !== links.length) {
        return c.json({ error: "Each Discord role can only be linked once." }, 400);
      }
      // Sync hands out linked roles, so a new link may only point at a role the person saving
      // could assign by hand. Links someone else made are kept as they are.
      const held = new Set(c.get("user")?.permissions ?? []);
      const existing = new Set((await roleLinks()).map((l) => `${l.discordRoleId}:${l.roleId}`));
      const permissionsOf = new Map(
        (await rolePermissions.all()).map((role) => [role.id, parsePermissions(role.permissions)]),
      );
      const beyond = links.some(
        (link) =>
          !existing.has(`${link.discordRoleId}:${link.roleId}`) &&
          (permissionsOf.get(link.roleId) ?? []).some((permission) => !held.has(permission)),
      );
      if (beyond) {
        return c.json(
          { error: "You can only link roles with permissions available to your account." },
          403,
        );
      }
      await db.transaction(async () => {
        await clearLinks.run();
        for (const link of links) {
          await insertLink.run(link.discordRoleId, link.discordName, link.roleId);
        }
      });
      await recordAudit(c, "settings.updated", "Changed Discord role links");
      return c.json(await snapshot());
    },
  )

  .post("/sync", rateLimit(2, 60), async (c) => {
    if (discordSyncRunning()) return c.json({ error: "A sync is already running." }, 409);
    if (!(await discordSyncConfig())) return c.json({ error: "Turn on role sync first." }, 400);
    const run = syncAllDiscordMembers().catch(() => null);
    await recordAudit(c, "settings.updated", "Started a Discord role sync");
    await Promise.race([run, Bun.sleep(SYNC_WAIT_MS)]);
    return c.json(await snapshot());
  });
