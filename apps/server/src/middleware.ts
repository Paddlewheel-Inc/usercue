import type { Permission } from "@usercue/shared";
import type { Server } from "bun";
import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { isExpired } from "./apikey-expiry";
import { db } from "./db";
import { env } from "./env";
import { ipAllowed, readIpRules } from "./ip-allow";
import { noteStaffOrigin } from "./origin";
import { notePresence } from "./presence";
import { clientAddress, fixedWindow, trustedProxies } from "./request-limit";
import {
  hasOwnerRole,
  hasPermission,
  parsePermissions,
  type RoleRef,
  readRoles,
  userPermissionsSql,
  userRolesSql,
} from "./roles";
import { hashSecret, sessionKey } from "./secret";

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  avatarUrl: string | null;
  roleId: number | null;
  roleName: string | null;
  roleIcon: string | null;
  roles: RoleRef[];
  permissions: Permission[];
  staff: boolean;
  suspended: boolean;
  hasPassword: boolean;
  emailUpdates: boolean;
  emailDigest: boolean;
  twoFactor: boolean;
  twoFactorRequired: boolean;
  bot: boolean;
}

export interface VisitorIdentity {
  name: string;
  provider: string;
}

export type AppEnv = {
  Bindings: Partial<Pick<Server<undefined>, "requestIP">>;
  Variables: {
    visitorId: string;
    user: SessionUser | null;
    identity: VisitorIdentity | null;
    apiKeyId: number | null;
    restrictedKey: boolean;
  };
};

const YEAR = 60 * 60 * 24 * 365;
const EMBED_VISITOR_ID = /^[A-Za-z0-9_-]{16,64}$/;
export const SESSION_TTL = 60 * 60 * 24 * 30;

export function randomToken(bytes = 32): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");
}

export function setCookieSafe(c: Context, name: string, value: string, maxAge: number) {
  setCookie(c, name, value, {
    httpOnly: true,
    sameSite: "Lax",
    secure: env.cookieSecure,
    path: "/",
    maxAge,
  });
}

interface SessionRow {
  id: number;
  email: string | null;
  name: string;
  avatar_url: string | null;
  role_id: number | null;
  suspended: number;
  has_password: number;
  email_updates: number;
  email_digest: number;
  permissions: string | null;
  roles: unknown;
  role_name: string | null;
  role_icon: string | null;
  totp_enabled?: number;
  require_two_factor?: number;
  source?: string;
  kind?: string;
}

const sessionSql = (where: string) =>
  `SELECT u.id, u.email, u.name, u.avatar_url, u.role_id, u.suspended,
          u.email_updates, u.email_digest, u.totp_enabled, s.source,
          CASE WHEN u.password_hash <> '' THEN 1 ELSE 0 END AS has_password,
          ${userPermissionsSql("u.id")} AS permissions, ${userRolesSql("u.id")} AS roles,
          r.name AS role_name, r.icon_url AS role_icon,
          (SELECT w.require_two_factor_staff FROM workspace w WHERE w.id = 1) AS require_two_factor
   FROM sessions s
   JOIN users u ON u.id = s.user_id
   LEFT JOIN roles r ON r.id = u.role_id
   WHERE s.id = ? AND s.expires_at > ? AND u.kind = 'person' ${where}`;

const findSession = db.query<SessionRow, [string, number]>(sessionSql("AND s.source <> 'embed'"));
const findEmbedSession = db.query<SessionRow, [string, number]>(
  sessionSql("AND s.source = 'embed'"),
);

export const EMBED_SESSION_HEADER = "x-embed-session";
const EMBED_SESSION_TOKEN = /^[A-Za-z0-9_-]{40,64}$/;

export function embedSessionToken(c: Context): string | null {
  const value = c.req.header(EMBED_SESSION_HEADER);
  return value && EMBED_SESSION_TOKEN.test(value) ? value : null;
}

const findIdentity = db.query<VisitorIdentity, [string]>(
  "SELECT name, provider FROM identities WHERE visitor_id = ?",
);
const deleteIdentity = db.query("DELETE FROM identities WHERE visitor_id = ?");

interface ApiKeySessionRow extends SessionRow {
  api_key_id: number;
  api_key_permissions: string;
  api_key_expires_at: number | null;
  api_key_allowed_ips: string;
  api_key_last_used_at: number | null;
}

const findApiKeySession = db.query<ApiKeySessionRow>(
  `SELECT k.id AS api_key_id, u.id, u.email, u.name, u.avatar_url, u.role_id, u.suspended,
          u.email_updates, u.email_digest, u.kind,
          CASE WHEN u.password_hash <> '' THEN 1 ELSE 0 END AS has_password,
          ${userPermissionsSql("u.id")} AS permissions, ${userRolesSql("u.id")} AS roles,
          r.name AS role_name, r.icon_url AS role_icon,
          k.permissions AS api_key_permissions, k.expires_at AS api_key_expires_at,
          k.allowed_ips AS api_key_allowed_ips, k.last_used_at AS api_key_last_used_at
   FROM api_keys k
   JOIN users u ON u.id = k.user_id
   LEFT JOIN roles r ON r.id = u.role_id
   WHERE k.key_hash = ?`,
);
const API_KEY_USE_INTERVAL = 60;
const markApiKeyUsed = db.query(
  `UPDATE api_keys SET last_used_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ? AND (last_used_at IS NULL OR last_used_at < EXTRACT(EPOCH FROM NOW())::BIGINT - ?)`,
);

export function toPublicUser(user: SessionUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    roleId: user.roleId,
    roleName: user.roleName,
    roleIcon: user.roleIcon,
    roles: user.roles,
    permissions: user.permissions,
    staff: user.staff,
    suspended: user.suspended,
    hasPassword: user.hasPassword,
    emailUpdates: user.emailUpdates,
    emailDigest: user.emailDigest,
    twoFactor: user.twoFactor,
    twoFactorRequired: user.twoFactorRequired,
    bot: user.bot,
  };
}

function toSessionUser(row: SessionRow): SessionUser {
  const permissions = parsePermissions(row.permissions);
  return {
    id: row.id,
    email: row.email ?? "",
    name: row.name,
    avatarUrl: row.avatar_url || null,
    roleId: row.role_id,
    roleName: row.role_name,
    roleIcon: row.role_icon || null,
    roles: readRoles(row.roles),
    permissions,
    staff: hasPermission(permissions, "dashboard"),
    suspended: row.suspended === 1,
    hasPassword: row.has_password === 1,
    emailUpdates: row.email_updates === 1,
    emailDigest: row.email_digest === 1,
    twoFactor: row.totp_enabled === 1,
    twoFactorRequired: false,
    bot: row.kind === "bot",
  };
}

function toBrowserUser(row: SessionRow): SessionUser {
  const user = toSessionUser(row);
  if (row.source && user.permissions.length > 0) {
    return { ...user, permissions: [], staff: false };
  }
  if (row.require_two_factor !== 1 || !user.staff || !user.hasPassword || user.twoFactor) {
    return user;
  }
  return { ...user, permissions: [], staff: false, twoFactorRequired: true };
}

export const identify = createMiddleware<AppEnv>(async (c, next) => {
  let visitorId = getCookie(c, "vid");
  if (!visitorId || !EMBED_VISITOR_ID.test(visitorId)) {
    const embedded = c.req.header("x-visitor-id");
    if (embedded && EMBED_VISITOR_ID.test(embedded)) {
      visitorId = embedded;
    } else {
      visitorId = randomToken(16);
      setCookieSafe(c, "vid", visitorId, YEAR);
    }
  }
  c.set("visitorId", visitorId);

  const now = Math.floor(Date.now() / 1000);
  const embedded = embedSessionToken(c);
  const sid = getCookie(c, "sid");
  const row = embedded
    ? await findEmbedSession.get(sessionKey(embedded), now)
    : sid
      ? await findSession.get(sessionKey(sid), now)
      : undefined;
  const user = row ? toBrowserUser(row) : null;
  c.set("user", user);
  c.set("apiKeyId", null);
  c.set("restrictedKey", false);
  if (user?.staff) noteStaffOrigin(new URL(c.req.url).origin);
  if (user && !user.suspended) notePresence(user.id);

  const identity = (await findIdentity.get(visitorId)) ?? null;
  if (!row && identity) {
    await deleteIdentity.run(visitorId);
    c.set("identity", null);
  } else {
    c.set("identity", identity);
  }

  await next();
});

type ApiKeyResult =
  | { ok: true; user: SessionUser; row: ApiKeySessionRow; restricted: boolean }
  | { ok: false; error: string; status: 401 | 403 };

async function resolveApiKey(c: Context<AppEnv>, authorization: string): Promise<ApiKeyResult> {
  const match = /^Bearer\s+(uc_[A-Za-z0-9_-]+)$/i.exec(authorization);
  const token = match?.[1];
  if (!token) return { ok: false, error: "Invalid API key", status: 401 };

  const row = await findApiKeySession.get(hashSecret(token));
  if (!row) return { ok: false, error: "Invalid API key", status: 401 };
  if (isExpired(row.api_key_expires_at)) {
    return { ok: false, error: "API key expired", status: 401 };
  }
  if (!ipAllowed(clientIp(c), readIpRules(row.api_key_allowed_ips))) {
    return { ok: false, error: "This API key can't be used from this IP address.", status: 403 };
  }

  const owner = toSessionUser(row);
  const permissions = parsePermissions(row.api_key_permissions).filter((permission) =>
    owner.permissions.includes(permission),
  );
  const user: SessionUser = {
    ...owner,
    permissions,
    staff: hasPermission(permissions, "dashboard"),
  };
  if (user.suspended) return { ok: false, error: "Your account has been suspended.", status: 403 };
  const restricted =
    row.api_key_expires_at !== null ||
    readIpRules(row.api_key_allowed_ips).length > 0 ||
    owner.permissions.some((p) => !permissions.includes(p));
  return { ok: true, user, row, restricted };
}

export async function apiKeyUser(c: Context<AppEnv>): Promise<SessionUser | null> {
  const authorization = c.req.header("Authorization");
  if (!authorization) return null;
  const result = await resolveApiKey(c, authorization);
  return result.ok ? result.user : null;
}

function apiKeyMiddleware(required: boolean): MiddlewareHandler<AppEnv> {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (c.get("apiKeyId") !== null) return next();

    const authorization = c.req.header("Authorization");
    if (!authorization) {
      if (required) return c.json({ error: "API key required" }, 401);
      return next();
    }

    const result = await resolveApiKey(c, authorization);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    const { user, row } = result;

    c.set("user", user);
    c.set("identity", null);
    c.set("visitorId", `api-key:${row.api_key_id}`);
    c.set("apiKeyId", row.api_key_id);
    c.set("restrictedKey", result.restricted);
    const lastUsed = row.api_key_last_used_at;
    if (lastUsed === null || Date.now() / 1000 - lastUsed > API_KEY_USE_INTERVAL) {
      await markApiKeyUsed.run(row.api_key_id, API_KEY_USE_INTERVAL);
    }
    await next();
  });
}

export const authenticateApiKey = apiKeyMiddleware(false);
export const requireApiKey = apiKeyMiddleware(true);

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
  await next();
});

export function requirePermission(...needed: Permission[]): MiddlewareHandler<AppEnv> {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
    if (!needed.some((permission) => hasPermission(user.permissions, permission))) {
      return c.json({ error: "Forbidden" }, 403);
    }
    await next();
  });
}

export function requireOwner(message: string): MiddlewareHandler<AppEnv> {
  return createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
    if (!hasPermission(user.permissions, "manage_settings") || !(await hasOwnerRole(user.roles))) {
      return c.json({ error: message }, 403);
    }
    await next();
  });
}

const BOT_REFUSED =
  "Bots can't change accounts or keys. A person with Manage bots can do it in Settings, Bots.";

export const refuseBots = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get("user")?.bot) return c.json({ error: BOT_REFUSED }, 403);
  await next();
});

export const refuseBotAccountChanges = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.method !== "GET" && c.get("user")?.bot) return c.json({ error: BOT_REFUSED }, 403);
  await next();
});

export const requireKeyAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get("user")?.bot) return c.json({ error: BOT_REFUSED }, 403);
  if (c.get("restrictedKey"))
    return c.json({ error: "Sign in to manage API keys with this account." }, 403);
  await next();
});

const directSession = db.query<{ source: string }, [string]>(
  "SELECT source FROM sessions WHERE id = ?",
);

export const requireDirectSession = createMiddleware<AppEnv>(async (c, next) => {
  const sid = getCookie(c, "sid");
  const row = sid && !embedSessionToken(c) ? await directSession.get(sessionKey(sid)) : undefined;
  if (!row || row.source) {
    return c.json({ error: "Sign in to this site directly to make this change." }, 403);
  }
  await next();
});

export const requireTeam = requirePermission("dashboard");

export async function sessionIsStaff(token: string): Promise<boolean> {
  if (!token) return false;
  const row = await findSession.get(sessionKey(token), Math.floor(Date.now() / 1000));
  if (!row) return false;
  const user = toBrowserUser(row);
  return user.staff && !user.suspended;
}

export function clientIp(c: Context<AppEnv>): string | undefined {
  const peer = c.env?.requestIP?.(c.req.raw)?.address;
  return peer
    ? clientAddress(peer, c.req.header("x-forwarded-for") ?? "", trustedProxies)
    : undefined;
}

export function rateLimit(limit: number, windowSeconds: number): MiddlewareHandler<AppEnv> {
  const byIdentity = fixedWindow(limit, windowSeconds);
  const byAddress = fixedWindow(limit * 10, windowSeconds);
  return async (c, next) => {
    const user = c.get("user");
    const key = user ? `user:${user.id}` : `guest:${c.get("visitorId")}`;
    const ip = clientIp(c);
    if ((!user && ip && !byAddress(ip)) || !byIdentity(key)) {
      c.header("Retry-After", String(windowSeconds));
      return c.json({ error: "Too many requests. Wait a minute, then try again." }, 429);
    }
    await next();
  };
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function crossSiteWrite(
  method: string,
  headers: { site?: string; origin?: string; authorization?: string },
  host: string,
): boolean {
  if (SAFE_METHODS.has(method.toUpperCase()) || headers.authorization) return false;
  if (headers.site) return headers.site !== "same-origin" && headers.site !== "none";
  if (!headers.origin) return false;
  try {
    return new URL(headers.origin).host !== host;
  } catch {
    return true;
  }
}

export const sameOriginWrites = createMiddleware(async (c, next) => {
  const blocked = crossSiteWrite(
    c.req.method,
    {
      site: c.req.header("sec-fetch-site"),
      origin: c.req.header("origin"),
      authorization: c.req.header("authorization"),
    },
    c.req.header("host") ?? new URL(c.req.url).host,
  );
  if (blocked) return c.json({ error: "Cross-site request blocked" }, 403);
  await next();
});
