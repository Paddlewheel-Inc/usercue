import {
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { Context } from "hono";
import { deleteCookie, getCookie } from "hono/cookie";
import { db } from "./db";
import { emailEnabled, escapeHtml, plainSubject, sendEmail } from "./mail";
import { type AppEnv, randomToken, setCookieSafe } from "./middleware";
import { publicOrigin } from "./oauth";
import { emailOrigin } from "./origin";
import { hashSecret, sessionKey } from "./secret";
import { workspaceBranding } from "./workspace";

export const PASSKEY_LIMIT = 20;
const CHALLENGE_TTL = 5 * 60;
const COOKIE = "pk";
const TRANSPORTS: AuthenticatorTransport[] = ["ble", "hybrid", "internal", "nfc", "usb"];

type Purpose = "register" | "sign_in" | "two_factor";

interface PasskeyRow {
  id: number;
  user_id: number;
  credential_id: string;
  public_key: string;
  counter: number;
  transports: string;
  password_hash: string;
}

export interface PasskeySummary {
  id: number;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

const listRows = db.query<{
  id: number;
  name: string;
  created_at: number;
  last_used_at: number | null;
}>("SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY id");
const credentialsFor = db.query<{ credential_id: string; transports: string }>(
  "SELECT credential_id, transports FROM passkeys WHERE user_id = ? ORDER BY id",
);
const countFor = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM passkeys WHERE user_id = ?",
);
const insertPasskey = db.query<{ id: number }>(
  `INSERT INTO passkeys (user_id, credential_id, public_key, counter, transports, name)
   SELECT $user::int, $credential::text, $key::text, $counter::bigint, $transports::text, $name::text
   WHERE (SELECT COUNT(*) FROM passkeys WHERE user_id = $user::int) < $limit::int
   ON CONFLICT (credential_id) DO NOTHING RETURNING id`,
);
const deletePasskey = db.query<{ name: string }>(
  "DELETE FROM passkeys WHERE id = ? AND user_id = ? RETURNING name",
);
const findCredential = db.query<PasskeyRow>(
  `SELECT p.id, p.user_id, p.credential_id, p.public_key, p.counter, p.transports,
          u.password_hash
   FROM passkeys p JOIN users u ON u.id = p.user_id
   WHERE p.credential_id = ? AND u.kind = 'person' AND u.suspended = 0`,
);
const markUsed = db.query<{ id: number }>(
  `UPDATE passkeys SET counter = GREATEST(counter, ?),
     last_used_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ? RETURNING id`,
);
const holdSession = db.query<{ id: string }>("SELECT id FROM sessions WHERE id = ? FOR SHARE");
const readPassword = db.query<{ password_hash: string }>(
  "SELECT password_hash FROM users WHERE id = ?",
);
const lockPassword = db.query<{ password_hash: string }>(
  "SELECT password_hash FROM users WHERE id = ? FOR UPDATE",
);
const insertChallenge = db.query(
  `INSERT INTO passkey_challenges (id, user_id, purpose, challenge, expires_at)
   VALUES (?, ?, ?, ?, ?)`,
);
const takeChallenge = db.query<{ user_id: number | null; challenge: string }>(
  `DELETE FROM passkey_challenges WHERE id = ? AND purpose = ? AND expires_at > ?
   RETURNING user_id, challenge`,
);
const pruneChallenges = db.query("DELETE FROM passkey_challenges WHERE expires_at < ?");

const now = () => Math.floor(Date.now() / 1000);

export function passkeyOrigin(c: Context): string | null {
  return emailOrigin(new URL(c.req.url).origin);
}

function relyingParty(c: Context<AppEnv>) {
  const origin = passkeyOrigin(c);
  if (!origin) throw new Error("Passkeys need PUBLIC_URL or USERCUE_DOMAIN");
  return { origin, rpID: new URL(origin).hostname };
}

function transportList(value: string): AuthenticatorTransport[] {
  return TRANSPORTS.filter((transport) => value.split(",").includes(transport));
}

async function saveChallenge(
  c: Context<AppEnv>,
  purpose: Purpose,
  userId: number | null,
  challenge: string,
) {
  const token = randomToken();
  await pruneChallenges.run(now());
  await insertChallenge.run(hashSecret(token), userId, purpose, challenge, now() + CHALLENGE_TTL);
  setCookieSafe(c, COOKIE, token, CHALLENGE_TTL);
}

async function claimChallenge(c: Context<AppEnv>, purpose: Purpose) {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  deleteCookie(c, COOKIE, { path: "/" });
  return (await takeChallenge.get(hashSecret(token), purpose, now())) ?? null;
}

export async function listPasskeys(userId: number): Promise<PasskeySummary[]> {
  return (await listRows.all(userId)).map((row) => ({
    id: row.id,
    name: row.name,
    createdAt: Number(row.created_at),
    lastUsedAt: row.last_used_at === null ? null : Number(row.last_used_at),
  }));
}

export async function passkeyCount(userId: number) {
  return (await countFor.get(userId))?.n ?? 0;
}

async function credentialDescriptors(userId: number) {
  return (await credentialsFor.all(userId)).map((row) => ({
    id: row.credential_id,
    transports: transportList(row.transports),
  }));
}

export async function registrationOptions(
  c: Context<AppEnv>,
  user: { id: number; name: string; email: string | null },
  siteName: string,
) {
  const { rpID } = relyingParty(c);
  const options = await generateRegistrationOptions({
    rpName: siteName,
    rpID,
    userName: user.email || user.name,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(`user-${user.id}`),
    attestationType: "none",
    excludeCredentials: await credentialDescriptors(user.id),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  await saveChallenge(c, "register", user.id, options.challenge);
  return options;
}

export async function registerPasskey(
  c: Context<AppEnv>,
  userId: number,
  name: string,
  response: RegistrationResponseJSON,
): Promise<"saved" | "duplicate" | "full" | "invalid"> {
  const challenge = await claimChallenge(c, "register");
  if (!challenge || challenge.user_id !== userId) return "invalid";
  const passwordHash = (await readPassword.get(userId))?.password_hash;
  if (!passwordHash) return "invalid";
  const { origin, rpID } = relyingParty(c);
  let result: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
  try {
    result = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: false,
    });
  } catch {
    return "invalid";
  }
  if (!result.verified) return "invalid";
  const { credential } = result.registrationInfo;
  const sid = getCookie(c, "sid");
  if (!sid) return "invalid";
  const saved = await db.transaction(async () => {
    if ((await lockPassword.get(userId))?.password_hash !== passwordHash) {
      return "signed_out" as const;
    }
    if (!(await holdSession.get(sessionKey(sid)))) return "signed_out" as const;
    return insertPasskey.get({
      user: userId,
      credential: credential.id,
      key: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: transportList((credential.transports ?? []).join(",")).join(","),
      name,
      limit: PASSKEY_LIMIT,
    });
  });
  if (saved === "signed_out") return "invalid";
  if (saved) return "saved";
  return (await passkeyCount(userId)) >= PASSKEY_LIMIT ? "full" : "duplicate";
}

export async function removePasskey(userId: number, id: number) {
  return (await deletePasskey.get(id, userId))?.name ?? null;
}

export async function signInOptions(c: Context<AppEnv>) {
  const { rpID } = relyingParty(c);
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
  await saveChallenge(c, "sign_in", null, options.challenge);
  return options;
}

export async function twoFactorOptions(c: Context<AppEnv>, userId: number) {
  const allowCredentials = await credentialDescriptors(userId);
  if (!allowCredentials.length) return null;
  const { rpID } = relyingParty(c);
  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials,
    userVerification: "preferred",
  });
  await saveChallenge(c, "two_factor", userId, options.challenge);
  return options;
}

export async function checkPasskey(
  c: Context<AppEnv>,
  purpose: "sign_in" | "two_factor",
  response: AuthenticationResponseJSON,
  userId?: number,
): Promise<{ userId: number; passwordHash: string } | null> {
  const challenge = await claimChallenge(c, purpose);
  if (!challenge) return null;
  if (userId !== undefined && challenge.user_id !== userId) return null;
  const row = await findCredential.get(response.id);
  if (!row || (userId !== undefined && row.user_id !== userId)) return null;
  const { origin, rpID } = relyingParty(c);
  try {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: row.credential_id,
        publicKey: new Uint8Array(Buffer.from(row.public_key, "base64url")),
        counter: Number(row.counter),
        transports: transportList(row.transports),
      },
      requireUserVerification: purpose === "sign_in",
    });
    if (!result.verified) return null;
    if (!(await markUsed.get(result.authenticationInfo.newCounter, row.id))) return null;
  } catch {
    return null;
  }
  return { userId: row.user_id, passwordHash: row.password_hash };
}

function addedAt(date: Date) {
  const day = date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const time = date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
  return `${day} at ${time} UTC`;
}

export async function sendPasskeyAddedEmail(
  c: Context<AppEnv>,
  to: string,
  passkeyName: string,
  now = new Date(),
) {
  if (!to || !(await emailEnabled())) return { sent: false };
  const site = plainSubject((await workspaceBranding()).name) || "UserCue";
  const origin = emailOrigin(publicOrigin(c));
  const link = origin ? escapeHtml(`${origin}/account#passkeys`) : "";
  const button = link
    ? `<p style="margin:0 0 24px">
    <a href="${link}" style="display:inline-block;background:#ff2b87;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:999px">
      Review your passkeys
    </a>
  </p>
  <p style="font-size:12px;line-height:1.5;color:#a1a1aa;margin:0;word-break:break-all">${link}</p>`
    : "";
  return sendEmail({
    to,
    subject: `A passkey was added to your ${site} account`,
    html: `<div style="font-family:ui-sans-serif,system-ui,sans-serif;max-width:440px;margin:0 auto;padding:32px 8px;color:#18181b">
  <p style="font-size:16px;font-weight:600;margin:0 0 8px">A passkey was added to your account</p>
  <p style="font-size:14px;line-height:1.5;color:#52525b;margin:0 0 12px">
    A passkey named <strong>${escapeHtml(passkeyName)}</strong> was added to your ${escapeHtml(site)} account on ${addedAt(now)}. It can sign in to your account without your password.
  </p>
  <p style="font-size:14px;line-height:1.5;color:#52525b;margin:0 0 20px">
    If this wasn't you, change your password straight away. That removes every passkey and signs out everywhere else.
  </p>
  ${button}
</div>`,
  });
}
