import {
  API_KEY_EXPIRIES,
  API_KEY_EXPIRY_LABELS,
  BIO_LIMIT,
  BOT_LIMITS,
  LIMITS,
  normalizeBio,
  PERMISSIONS,
  type Permission,
} from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { expiryFrom, isExpired } from "../apikey-expiry";
import { needsOwnerApproval } from "../approvals";
import { recordAudit } from "../audit";
import { db } from "../db";
import { currentPlan, withinPlanLimit } from "../entitlements";
import { parseIpRules, readIpRules } from "../ip-allow";
import {
  type AppEnv,
  randomToken,
  refuseBots,
  requireKeyAdmin,
  requirePermission,
  type SessionUser,
} from "../middleware";
import {
  encodePermissions,
  ownerRoleId,
  parsePermissions,
  readRoles,
  setUserRoles,
  userPermissionsSql,
  userRolesSql,
} from "../roles";
import { hashSecret } from "../secret";
import { stepUpError } from "../two-factor";
import { copyUserName } from "../userNames";
import { vValidator } from "../validator";
import { userStaffSql } from "../visibility";
import { allowedIpsInput, ipRuleError, KEY_NOT_REGENERATED, manageAccounts } from "./settings";

interface BotRow {
  id: number;
  name: string;
  avatar_url: string;
  bio: string;
  suspended: number;
  created_at: number;
  created_by: number | null;
  created_by_name: string | null;
  permissions: string | null;
  roles: unknown;
}

interface BotKeyRow {
  id: number;
  user_id: number;
  name: string;
  created_at: number;
  last_used_at: number | null;
  expires_at: number | null;
  allowed_ips: string;
}

interface RoleRow {
  id: number;
  name: string;
  key: string | null;
  icon_url: string;
  permissions: string;
}

const botSelect = `SELECT u.id, u.name, u.avatar_url, u.bio, u.suspended, u.created_at, u.created_by,
     c.name AS created_by_name,
     ${userPermissionsSql("u.id")} AS permissions, ${userRolesSql("u.id")} AS roles
   FROM users u
   LEFT JOIN users c ON c.id = u.created_by
   WHERE u.kind = 'bot'`;

const listBots = db.query<BotRow>(`${botSelect} ORDER BY lower(u.name), u.id`);
const findBot = db.query<BotRow>(`${botSelect} AND u.id = ?`);
const listKeys = db.query<BotKeyRow>(
  `SELECT k.id, k.user_id, k.name, k.created_at, k.last_used_at, k.expires_at, k.allowed_ips
   FROM api_keys k JOIN users u ON u.id = k.user_id
   WHERE u.kind = 'bot'
   ORDER BY k.created_at DESC, k.id DESC`,
);
const countKeys = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM api_keys WHERE user_id = ?",
);
const listRoles = db.query<RoleRow>(
  "SELECT id, name, key, icon_url, permissions FROM roles ORDER BY position, id",
);
const takenName = db.query<{ kind: string }>(
  `SELECT u.kind FROM users u
   WHERE lower(u.name) = lower($name) AND u.id <> COALESCE($id::int, -1)
     AND (u.kind = 'bot' OR ${userStaffSql("u.id")})
   LIMIT 1`,
);
const insertBot = db.query<{ id: number }>(
  `INSERT INTO users (email, name, password_hash, avatar_url, bio, kind, created_by,
                      email_updates, email_digest)
   VALUES (NULL, ?, '', ?, ?, 'bot', ?, 0, 0)
   RETURNING id`,
);
const updateBot = db.query(
  `UPDATE users
   SET name = COALESCE(?::text, name),
       avatar_url = COALESCE(?::text, avatar_url),
       bio = COALESCE(?::text, bio),
       suspended = COALESCE(?::int, suspended)
   WHERE id = ? AND kind = 'bot'`,
);
const deleteBot = db.query("DELETE FROM users WHERE id = ? AND kind = 'bot'");
const insertKey = db.query<BotKeyRow>(
  `INSERT INTO api_keys (user_id, name, key_hash, prefix, permissions, expires_at, allowed_ips)
   VALUES (?, ?, ?, '', ?, ?::bigint, ?)
   RETURNING id, user_id, name, created_at, last_used_at, expires_at, allowed_ips`,
);
const regenerateKey = db.query<BotKeyRow>(
  `UPDATE api_keys
   SET key_hash = ?, last_used_at = NULL,
       last_modified_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ? AND user_id = ?
     AND (expires_at IS NULL OR expires_at > EXTRACT(EPOCH FROM NOW())::BIGINT)
   RETURNING id, user_id, name, created_at, last_used_at, expires_at, allowed_ips`,
);
const deleteKey = db.query<{ name: string }>(
  "DELETE FROM api_keys WHERE id = ? AND user_id = ? RETURNING name",
);

const idParam = v.object({
  id: v.pipe(
    v.string(),
    v.transform(Number),
    v.integer(),
    v.minValue(1),
    v.maxValue(Number.MAX_SAFE_INTEGER),
  ),
});
const keyParam = v.object({
  id: idParam.entries.id,
  keyId: idParam.entries.id,
});

const BIO_TOO_LONG = `Keep the description to ${BIO_LIMIT} characters or fewer.`;
const description = v.pipe(
  v.string(),
  v.maxLength(BIO_LIMIT * 10, BIO_TOO_LONG),
  v.transform(normalizeBio),
  v.maxLength(BIO_LIMIT, BIO_TOO_LONG),
);
export const avatarUrl = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(200),
  v.check(
    (value) => !value || /^\/api\/uploads\/[A-Za-z0-9._-]+$/.test(value),
    "Upload a JPEG, PNG, or SVG image.",
  ),
);
export const botName = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(BOT_LIMITS.name));
const roleIds = v.pipe(
  v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
  v.maxLength(50),
  v.transform((items) => [...new Set(items)]),
);

function holdsAll(actor: SessionUser, permissions: readonly Permission[]) {
  return permissions.every((permission) => actor.permissions.includes(permission));
}

function serializeKey(row: BotKeyRow) {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    expired: isExpired(row.expires_at),
    allowedIps: readIpRules(row.allowed_ips),
  };
}

function serializeBot(row: BotRow, keys: BotKeyRow[], actor: SessionUser) {
  const permissions = parsePermissions(row.permissions);
  return {
    id: row.id,
    name: row.name,
    avatarUrl: row.avatar_url || null,
    description: row.bio,
    suspended: row.suspended === 1,
    createdAt: row.created_at,
    createdBy: row.created_by_name,
    roles: readRoles(row.roles),
    permissions,
    canManage: holdsAll(actor, permissions),
    keys: keys.filter((key) => key.user_id === row.id).map(serializeKey),
  };
}

async function payload(actor: SessionUser) {
  const [rows, keys, roles, plan, owner] = await Promise.all([
    listBots.all(),
    listKeys.all(),
    listRoles.all(),
    currentPlan(),
    ownerRoleId(),
  ]);
  return {
    bots: rows.map((row) => serializeBot(row, keys, actor)),
    roles: roles
      .filter((role) => role.id !== owner)
      .map((role) => {
        const permissions = parsePermissions(role.permissions);
        return {
          id: role.id,
          name: role.name,
          iconUrl: role.icon_url || null,
          permissions,
          assignable: holdsAll(actor, permissions),
        };
      }),
    limit: { used: rows.length, max: plan.entitlements.limits.bots },
  };
}

type RoleCheck = { ok: true; roles: RoleRow[] } | { ok: false; error: string; status: 403 | 404 };

async function checkRoles(actor: SessionUser, ids: number[]): Promise<RoleCheck> {
  const all = await listRoles.all();
  const owner = await ownerRoleId();
  const roles = ids.map((id) => all.find((role) => role.id === id));
  if (roles.some((role) => !role)) return { ok: false, error: "Role not found", status: 404 };
  const found = roles.filter((role): role is RoleRow => Boolean(role));
  if (found.some((role) => role.id === owner)) {
    return { ok: false, error: "Bots can't have the Owner role.", status: 403 };
  }
  const permissions = found.flatMap((role) => parsePermissions(role.permissions));
  if (!holdsAll(actor, permissions)) {
    return {
      ok: false,
      error: "You can only give a bot roles with permissions your account has.",
      status: 403,
    };
  }
  if (permissions.includes("dashboard") && (await needsOwnerApproval(actor))) {
    return {
      ok: false,
      error: "Only an owner can give a bot dashboard access while owner approval is on.",
      status: 403,
    };
  }
  return { ok: true, roles: found };
}

export async function nameError(name: string, id: number | null) {
  const taken = await takenName.get({ name, id });
  if (!taken) return null;
  return taken.kind === "bot"
    ? "Another bot already has that name."
    : "A staff member has that name. Pick a different name so people can tell them apart.";
}

type Loaded =
  | { ok: true; actor: SessionUser; bot: BotRow }
  | { ok: false; error: string; status: 401 | 403 | 404 };

async function loadBot(actor: SessionUser | null, id: number): Promise<Loaded> {
  if (!actor) return { ok: false, error: "Unauthorized", status: 401 };
  const bot = await findBot.get(id);
  if (!bot) return { ok: false, error: "Bot not found", status: 404 };
  if (!holdsAll(actor, parsePermissions(bot.permissions))) {
    return {
      ok: false,
      error: "You can only manage bots whose permissions you also have.",
      status: 403,
    };
  }
  return { ok: true, actor, bot };
}

export const bots = new Hono<AppEnv>()
  .use("*", refuseBots)
  .get("/", requirePermission("manage_bots"), async (c) => {
    const actor = c.get("user");
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    return c.json(await payload(actor));
  })

  .post(
    "/",
    manageAccounts("manage_bots"),
    vValidator(
      "json",
      v.object({
        name: botName,
        avatarUrl: v.optional(avatarUrl, ""),
        description: v.optional(description, ""),
        roleIds: v.optional(roleIds, []),
      }),
    ),
    async (c) => {
      const actor = c.get("user");
      if (!actor) return c.json({ error: "Unauthorized" }, 401);
      const stale = await stepUpError(c);
      if (stale) return stale;
      const body = c.req.valid("json");
      const named = await nameError(body.name, null);
      if (named) return c.json({ error: named }, 409);
      const check = await checkRoles(actor, body.roleIds);
      if (!check.ok) return c.json({ error: check.error }, check.status);
      const outcome = await withinPlanLimit("bots", 1, async () => {
        const row = await insertBot.get(body.name, body.avatarUrl, body.description, actor.id);
        if (!row) throw new Error("Bot insert did not return a row");
        await setUserRoles(
          row.id,
          check.roles.map((role) => role.id),
        );
        return row.id;
      });
      if ("blocked" in outcome) return c.json(outcome.blocked, 403);
      const roleNames = check.roles.map((role) => role.name).join(", ");
      await recordAudit(
        c,
        "bot.created",
        `Created bot “${body.name}”${roleNames ? ` with ${roleNames}` : ""}`,
      );
      return c.json({ id: outcome.result, ...(await payload(actor)) }, 201);
    },
  )

  .patch(
    "/:id",
    manageAccounts("manage_bots"),
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        name: v.optional(botName),
        avatarUrl: v.optional(avatarUrl),
        description: v.optional(description),
        roleIds: v.optional(roleIds),
        suspended: v.optional(v.boolean()),
      }),
    ),
    async (c) => {
      const loaded = await loadBot(c.get("user"), c.req.valid("param").id);
      if (!loaded.ok) return c.json({ error: loaded.error }, loaded.status);
      const { actor, bot } = loaded;
      const body = c.req.valid("json");
      if (Object.values(body).every((value) => value === undefined)) {
        return c.json({ error: "Nothing to update." }, 400);
      }
      if (body.roleIds !== undefined) {
        const stale = await stepUpError(c);
        if (stale) return stale;
      }
      if (body.name !== undefined && body.name.toLowerCase() !== bot.name.toLowerCase()) {
        const named = await nameError(body.name, bot.id);
        if (named) return c.json({ error: named }, 409);
      }
      let roles: RoleRow[] | undefined;
      if (body.roleIds !== undefined) {
        const check = await checkRoles(actor, body.roleIds);
        if (!check.ok) return c.json({ error: check.error }, check.status);
        roles = check.roles;
      }
      await db.transaction(async () => {
        await updateBot.run(
          body.name ?? null,
          body.avatarUrl ?? null,
          body.description ?? null,
          body.suspended === undefined ? null : Number(body.suspended),
          bot.id,
        );
        if (body.name !== undefined) await copyUserName(bot.id, bot.name, body.name);
        if (roles) {
          await setUserRoles(
            bot.id,
            roles.map((role) => role.id),
          );
        }
      });
      const changes = [
        body.name !== undefined && body.name !== bot.name ? `renamed to “${body.name}”` : null,
        body.avatarUrl !== undefined ? "changed the picture" : null,
        body.description !== undefined ? "changed the description" : null,
        roles ? `roles set to ${roles.map((role) => role.name).join(", ") || "Member"}` : null,
        body.suspended === undefined ? null : body.suspended ? "suspended" : "unsuspended",
      ].filter(Boolean);
      if (changes.length) {
        await recordAudit(c, "bot.updated", `Updated bot “${bot.name}”: ${changes.join(", ")}`);
      }
      return c.json(await payload(actor));
    },
  )

  .delete("/:id", manageAccounts("manage_bots"), vValidator("param", idParam), async (c) => {
    const loaded = await loadBot(c.get("user"), c.req.valid("param").id);
    if (!loaded.ok) return c.json({ error: loaded.error }, loaded.status);
    const stale = await stepUpError(c);
    if (stale) return stale;
    await deleteBot.run(loaded.bot.id);
    await recordAudit(c, "bot.deleted", `Deleted bot “${loaded.bot.name}” and its keys`);
    return c.json(await payload(loaded.actor));
  })

  .post(
    "/:id/keys",
    requireKeyAdmin,
    manageAccounts("manage_bots"),
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(LIMITS.name)),
        expiry: v.optional(v.picklist(API_KEY_EXPIRIES), "never"),
        allowedIps: v.optional(allowedIpsInput, []),
      }),
    ),
    async (c) => {
      const loaded = await loadBot(c.get("user"), c.req.valid("param").id);
      if (!loaded.ok) return c.json({ error: loaded.error }, loaded.status);
      const { bot } = loaded;
      const stale = await stepUpError(c);
      if (stale) return stale;
      const { name, expiry, allowedIps } = c.req.valid("json");
      const ipRules = parseIpRules(allowedIps);
      if (!ipRules.ok) return c.json({ error: ipRuleError(ipRules.invalid) }, 400);
      if (((await countKeys.get(bot.id))?.n ?? 0) >= BOT_LIMITS.keys) {
        return c.json(
          { error: `A bot can have up to ${BOT_LIMITS.keys} keys. Revoke one you no longer use.` },
          400,
        );
      }
      const key = `uc_${randomToken(32)}`;
      const row = await insertKey.get(
        bot.id,
        name,
        hashSecret(key),
        encodePermissions([...PERMISSIONS]),
        expiryFrom(expiry),
        JSON.stringify(ipRules.rules),
      );
      if (!row) throw new Error("API key insert did not return a row");
      await recordAudit(
        c,
        "bot.key_created",
        `Created key “${name}” for bot “${bot.name}” (${API_KEY_EXPIRY_LABELS[expiry].toLowerCase()})`,
      );
      return c.json({ ...serializeKey(row), key }, 201);
    },
  )

  .post(
    "/:id/keys/:keyId/regenerate",
    requireKeyAdmin,
    manageAccounts("manage_bots"),
    vValidator("param", keyParam),
    async (c) => {
      const { id, keyId } = c.req.valid("param");
      const loaded = await loadBot(c.get("user"), id);
      if (!loaded.ok) return c.json({ error: loaded.error }, loaded.status);
      const { bot } = loaded;
      const stale = await stepUpError(c);
      if (stale) return stale;
      const key = `uc_${randomToken(32)}`;
      const row = await regenerateKey.get(hashSecret(key), keyId, bot.id);
      if (!row) return c.json({ error: KEY_NOT_REGENERATED }, 404);
      await recordAudit(
        c,
        "bot.key_regenerated",
        `Regenerated key “${row.name}” for bot “${bot.name}”`,
      );
      return c.json({ ...serializeKey(row), key });
    },
  )

  .delete(
    "/:id/keys/:keyId",
    requireKeyAdmin,
    manageAccounts("manage_bots"),
    vValidator("param", keyParam),
    async (c) => {
      const { id, keyId } = c.req.valid("param");
      const loaded = await loadBot(c.get("user"), id);
      if (!loaded.ok) return c.json({ error: loaded.error }, loaded.status);
      const deleted = await deleteKey.get(keyId, loaded.bot.id);
      if (!deleted) return c.json({ error: "Key not found" }, 404);
      await recordAudit(
        c,
        "bot.key_deleted",
        `Revoked key “${deleted.name}” for bot “${loaded.bot.name}”`,
      );
      return c.json(await payload(loaded.actor));
    },
  );
