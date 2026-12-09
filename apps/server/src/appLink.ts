import type { Context } from "hono";
import { deleteCookie, getCookie } from "hono/cookie";
import { recordAuditAs } from "./audit";
import { db } from "./db";
import { type AppEnv, setCookieSafe } from "./middleware";
import { hasOwnerRole, parsePermissions, readRoles } from "./roles";
import { signPayload, verifyPayload } from "./secret";

export const APP_PROVIDER = "app";
export const PENDING_COOKIE = "app_link";
export const PENDING_TTL = 10 * 60;

export interface AppSignInRow {
  enabled: number;
  trust_emails: number;
  secret_cipher: string;
  secret_hash: string;
  updated_at: number | null;
}

export interface AccountRow {
  id: number;
  email: string | null;
  name: string;
  suspended: number;
  totp_enabled: number;
  permissions: string | null;
  roles: unknown;
}

export interface PendingLink {
  sub: string;
  email: string;
  name: string;
}

const readSettings = db.query<AppSignInRow>(
  "SELECT enabled, trust_emails, secret_cipher, secret_hash, updated_at FROM app_sign_in WHERE id = 1",
);
const findLinked = db.query<{ user_id: number }>(
  `SELECT user_id FROM oauth_accounts WHERE provider = '${APP_PROVIDER}' AND subject = ?`,
);
const findLinkForUser = db.query<{ subject: string }>(
  `SELECT subject FROM oauth_accounts WHERE provider = '${APP_PROVIDER}' AND user_id = ?`,
);
const insertLink = db.query(
  `INSERT INTO oauth_accounts (provider, subject, user_id) VALUES ('${APP_PROVIDER}', ?, ?)
   ON CONFLICT (provider, subject) DO NOTHING`,
);
const findAccount = db.query<AccountRow>(
  `SELECT u.id, u.email, u.name, u.suspended, u.totp_enabled,
          (${permissionsSql("u.id")}) AS permissions, (${rolesSql("u.id")}) AS roles
   FROM users u WHERE u.id = ?`,
);
const findAccountByEmail = db.query<{ id: number }>("SELECT id FROM users WHERE email = ?");

function permissionsSql(id: string) {
  return `SELECT COALESCE(jsonb_agg(DISTINCT perm), '[]'::jsonb)::text
    FROM user_roles up JOIN roles up_r ON up_r.id = up.role_id
    CROSS JOIN LATERAL jsonb_array_elements_text(up_r.permissions::jsonb) AS perm
    WHERE up.user_id = ${id}`;
}

function rolesSql(id: string) {
  return `SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name)), '[]'::jsonb)
    FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ${id}`;
}

export async function appSignInSettings(): Promise<AppSignInRow> {
  return (
    (await readSettings.get()) ?? {
      enabled: 0,
      trust_emails: 0,
      secret_cipher: "",
      secret_hash: "",
      updated_at: null,
    }
  );
}

export async function appSignInReady() {
  const settings = await appSignInSettings();
  return settings.enabled === 1 && Boolean(settings.secret_cipher);
}

export async function linkedUserId(sub: string) {
  return (await findLinked.get(sub))?.user_id ?? null;
}

export async function appLinkFor(userId: number) {
  return (await findLinkForUser.get(userId))?.subject ?? null;
}

export async function loadAccount(id: number) {
  return (await findAccount.get(id)) ?? null;
}

export async function accountByEmail(email: string) {
  const row = await findAccountByEmail.get(email);
  return row ? loadAccount(row.id) : null;
}

export async function isTeamAccount(account: AccountRow) {
  const permissions = parsePermissions(account.permissions);
  return permissions.length > 0 || (await hasOwnerRole(readRoles(account.roles)));
}

export async function linkAccount(sub: string, userId: number): Promise<boolean> {
  await insertLink.run(sub, userId);
  return (await linkedUserId(sub)) === userId;
}

export function linkTicket(claims: PendingLink): string {
  const body = Buffer.from(
    JSON.stringify({
      k: "app-link",
      s: claims.sub,
      e: claims.email,
      n: claims.name,
      x: Math.floor(Date.now() / 1000) + PENDING_TTL,
    }),
  ).toString("base64url");
  return signPayload(body);
}

export function readTicket(ticket: string | undefined | null): PendingLink | null {
  if (!ticket || ticket.length > 2000) return null;
  const body = verifyPayload(ticket);
  if (!body) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      k?: unknown;
      s?: unknown;
      e?: unknown;
      n?: unknown;
      x?: unknown;
    };
    if (parsed.k !== "app-link" || typeof parsed.x !== "number") return null;
    if (parsed.x <= Math.floor(Date.now() / 1000)) return null;
    if (typeof parsed.s !== "string" || typeof parsed.e !== "string") return null;
    return { sub: parsed.s, email: parsed.e, name: typeof parsed.n === "string" ? parsed.n : "" };
  } catch {
    return null;
  }
}

export function holdPendingLink(c: Context<AppEnv>, ticket: string) {
  setCookieSafe(c, PENDING_COOKIE, ticket, PENDING_TTL);
}

export type LinkResult = "linked" | "mismatch" | "taken" | "off" | "suspended";

export async function linkSignedInAccount(
  pending: PendingLink,
  userId: number,
  how: string,
): Promise<LinkResult> {
  if (!(await appSignInReady())) return "off";
  const account = await loadAccount(userId);
  if (!account || account.suspended === 1) return "suspended";
  if (!account.email || account.email.toLowerCase() !== pending.email.toLowerCase()) {
    return "mismatch";
  }
  const existing = await linkedUserId(pending.sub);
  if (existing !== null && existing !== userId) return "taken";
  if (existing === userId) return "linked";
  if (!(await linkAccount(pending.sub, userId))) return "taken";
  await recordAuditAs(
    { id: account.id, name: account.name },
    "user.app_linked",
    `Linked ${account.name}'s account to the app sign-in ${how}`,
  );
  return "linked";
}

export async function completePendingLink(c: Context<AppEnv>, userId: number) {
  const ticket = getCookie(c, PENDING_COOKIE);
  if (!ticket) return;
  deleteCookie(c, PENDING_COOKIE, { path: "/" });
  const pending = readTicket(ticket);
  if (!pending) return;
  try {
    await linkSignedInAccount(pending, userId, "after signing in");
  } catch (error) {
    console.error(
      "Could not link the app sign-in:",
      error instanceof Error ? error.message : error,
    );
  }
}
