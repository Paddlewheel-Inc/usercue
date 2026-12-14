import type { Context } from "hono";
import { deleteCookie, getCookie } from "hono/cookie";
import {
  type AccountRow,
  accountByEmail,
  appSignInSettings,
  isTeamAccount,
  linkAccount,
  linkedUserId,
  linkTicket,
  loadAccount,
} from "./appLink";
import { verifyAppToken } from "./appToken";
import { recordAuditAs } from "./audit";
import { db } from "./db";
import { type AppEnv, embedSessionToken, randomToken } from "./middleware";
import { publicOrigin } from "./oauth";
import { memberRoleId } from "./roles";
import { decryptSecret, encryptSecret, hashSecret, SecretKeyError, sessionKey } from "./secret";
import { startEmbedSession } from "./session";
import { beginSignIn } from "./two-factor";
import { copyUserName } from "./userNames";

export const SECRET_PREFIX = "ucapp_";
const NAME_LIMIT = 60;
const AUDIT_EVERY = 12 * 60 * 60 * 1000;

const saveSettings = db.query(
  `UPDATE app_sign_in SET enabled = ?, trust_emails = ?, updated_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = 1`,
);
const saveSecret = db.query(
  `UPDATE app_sign_in SET secret_cipher = ?, secret_hash = ?, updated_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = 1`,
);
const pruneTokens = db.query("DELETE FROM app_sign_in_tokens WHERE expires_at < ?");
const claimToken = db.query<{ jti_hash: string }>(
  `INSERT INTO app_sign_in_tokens (jti_hash, expires_at) VALUES (?, ?)
   ON CONFLICT (jti_hash) DO NOTHING RETURNING jti_hash`,
);
const insertMember = db.query<{ id: number }>(
  `WITH created AS (
     INSERT INTO users (email, name, password_hash, role_id, avatar_url) VALUES (?, ?, '', ?, ?)
     ON CONFLICT (email) DO NOTHING RETURNING id, role_id
   ), granted AS (
     INSERT INTO user_roles (user_id, role_id) SELECT id, role_id FROM created
   )
   SELECT id FROM created`,
);
const applyProfile = db.query(
  "UPDATE users SET name = ?, avatar_url = COALESCE(?, avatar_url) WHERE id = ?",
);
const deleteSession = db.query("DELETE FROM sessions WHERE id = ?");

export function newSigningSecret() {
  return `${SECRET_PREFIX}${randomToken(32)}`;
}

export async function updateAppSignIn(enabled: boolean, trustEmails: boolean) {
  await saveSettings.run(enabled ? 1 : 0, trustEmails ? 1 : 0);
}

export async function storeSigningSecret(secret: string) {
  await saveSecret.run(encryptSecret(secret), hashSecret(secret));
}

export async function revealSigningSecret() {
  const settings = await appSignInSettings();
  return settings.secret_cipher ? decryptSecret(settings.secret_cipher) : null;
}

export type SignInMode = "cookie" | "embed";

export type SignInOutcome =
  | { kind: "session"; userId: number; embedSession: string | null; created: boolean }
  | { kind: "kept"; userId: number }
  | { kind: "challenge" }
  | { kind: "sign_in_first"; ticket: string; message: string }
  | { kind: "error"; status: 400 | 401 | 403 | 404 | 409 | 503; code: string; message: string };

const MESSAGES: Record<string, string> = {
  disabled: "Signing in from your app is turned off for this workspace.",
  not_configured: "Signing in from your app is turned off for this workspace.",
  malformed: "This sign-in link isn't valid.",
  algorithm: "This sign-in link isn't valid.",
  signature: "This sign-in link isn't valid.",
  claims: "This sign-in link is missing details.",
  expired: "This sign-in link has expired. Go back and try again.",
  not_yet_valid: "This sign-in link isn't valid yet. Check the clock on your app's server.",
  lifetime: "This sign-in link lasts too long. Links can last up to 10 minutes.",
  audience: "This sign-in link was made for a different site.",
  reused: "This sign-in link has already been used. Go back and try again.",
};

function refuse(
  code: string,
  status: 400 | 401 | 403 | 404 | 409 | 503 = 401,
  message = MESSAGES[code] ?? "Could not sign you in.",
): SignInOutcome {
  return { kind: "error", status, code, message };
}

const audited = new Map<string, number>();

async function auditSignIn(account: { id: number; name: string }, mode: SignInMode) {
  const key = `${account.id}:${mode}`;
  const last = audited.get(key) ?? 0;
  if (Date.now() - last < AUDIT_EVERY) return;
  if (audited.size > 10_000) audited.clear();
  audited.set(key, Date.now());
  await recordAuditAs(
    account,
    "user.app_signed_in",
    `${account.name} signed in from the app${mode === "embed" ? " in the widget" : ""}`,
  );
}

async function claimJti(jti: string, exp: number) {
  const now = Math.floor(Date.now() / 1000);
  await pruneTokens.run(now);
  return Boolean(await claimToken.get(hashSecret(`jti:${jti}`), exp));
}

async function createMember(email: string | null, name: string, avatarUrl: string | null) {
  const created = await insertMember.get(email, name, await memberRoleId(), avatarUrl ?? "");
  return created?.id ?? null;
}

export async function signInFromApp(
  c: Context<AppEnv>,
  token: unknown,
  mode: SignInMode,
): Promise<SignInOutcome> {
  const settings = await appSignInSettings();
  if (settings.enabled !== 1 || !settings.secret_cipher) return refuse("disabled", 404);
  let secret: string;
  try {
    secret = decryptSecret(settings.secret_cipher);
  } catch (error) {
    if (error instanceof SecretKeyError) {
      console.error(`Sign in from your app: ${error.message}`);
      return refuse(
        "secret_unreadable",
        503,
        "Signing in from your app needs setting up again. Ask the workspace owner to make a new signing secret.",
      );
    }
    throw error;
  }

  const now = Math.floor(Date.now() / 1000);
  const verified = verifyAppToken(token, secret, { now, audience: publicOrigin(c) });
  if (!verified.ok) return refuse(verified.reason);
  const claims = verified.claims;
  if (!(await claimJti(claims.jti, claims.exp))) return refuse("reused");

  const name = claims.name.slice(0, NAME_LIMIT);
  const current = c.get("user");
  let created = false;
  let account: AccountRow | null = null;

  const linkedId = await linkedUserId(claims.sub);
  if (mode === "cookie" && current && (current.staff || current.twoFactorRequired)) {
    const sameEmail =
      linkedId === null && claims.email !== null && current.email.toLowerCase() === claims.email;
    if (linkedId !== current.id && !sameEmail) {
      return refuse(
        "signed_in_team",
        409,
        "You're signed in to a team account here. Sign out first, then try again.",
      );
    }
  }
  if (linkedId !== null) {
    account = await loadAccount(linkedId);
    if (!account) return refuse("missing", 401, "Could not sign you in.");
  } else if (claims.email) {
    const existing = await accountByEmail(claims.email);
    if (existing) {
      const sameAccount = mode === "cookie" && current?.id === existing.id && !current.suspended;
      const trusted =
        settings.trust_emails === 1 &&
        existing.suspended === 0 &&
        existing.totp_enabled !== 1 &&
        !(await isTeamAccount(existing));
      if (!sameAccount && !trusted) {
        return {
          kind: "sign_in_first",
          ticket: linkTicket({ sub: claims.sub, email: claims.email, name }),
          message:
            "You already have an account here with this email. Sign in to it once, then come back to link it.",
        };
      }
      if (!(await linkAccount(claims.sub, existing.id))) {
        return refuse("taken", 409, "This person is already linked to another account.");
      }
      await recordAuditAs(
        existing,
        "user.app_linked",
        `Linked ${existing.name}'s account to the app sign-in ${
          sameAccount ? "while signed in" : "by a trusted email address"
        }`,
      );
      account = existing;
    }
  }

  if (!account) {
    const id = await createMember(claims.email, name, claims.avatarUrl);
    if (id === null) return refuse("conflict", 409, "Your account changed. Try again.");
    if (!(await linkAccount(claims.sub, id))) {
      return refuse("taken", 409, "This person is already linked to another account.");
    }
    account = await loadAccount(id);
    if (!account) return refuse("missing", 401, "Could not sign you in.");
    created = true;
    await recordAuditAs(account, "user.app_created", `${name} joined through the app sign-in`);
  }

  if (account.suspended === 1) {
    return refuse("suspended", 403, "Your account has been suspended.");
  }

  const signedInAs = current?.id === account.id && !current.suspended;
  if (await isTeamAccount(account)) {
    if (signedInAs && mode === "cookie") return { kind: "kept", userId: account.id };
    return refuse(
      "team_account",
      403,
      "Team accounts can't sign in from your app. Sign in to this site directly.",
    );
  }

  await db.transaction(async () => {
    await applyProfile.run(name, claims.avatarUrl, account.id);
    await copyUserName(account.id, account.name, name);
  });

  if (mode === "cookie") {
    if (signedInAs) {
      await auditSignIn(account, mode);
      return { kind: "kept", userId: account.id };
    }
    const outcome = await beginSignIn(c, account.id, undefined, "app");
    if (outcome === "blocked") return refuse("blocked", 403, "Sign-in unavailable.");
    const sid = getCookie(c, "sid");
    if (sid && current && current.id !== account.id) await deleteSession.run(sessionKey(sid));
    if (outcome === "challenge") {
      if (sid) deleteCookie(c, "sid", { path: "/" });
      return { kind: "challenge" };
    }
    await auditSignIn(account, mode);
    return { kind: "session", userId: account.id, embedSession: null, created };
  }

  if (account.totp_enabled === 1) {
    return refuse(
      "two_factor",
      403,
      "Your account uses two-factor sign-in, so open the board in a new tab to sign in.",
    );
  }
  const embedSession = await startEmbedSession(c, account.id);
  if (!embedSession) return refuse("blocked", 403, "Sign-in unavailable.");
  const previous = embedSessionToken(c);
  if (previous) await deleteSession.run(sessionKey(previous));
  await auditSignIn(account, mode);
  return { kind: "session", userId: account.id, embedSession, created };
}
