import type { ExtraConfirmation } from "@usercue/shared";
import type { Context } from "hono";
import { deleteCookie, getCookie } from "hono/cookie";
import { db } from "./db";
import { type AppEnv, randomToken, setCookieSafe } from "./middleware";
import { decryptSecret, encryptSecret, hashSecret, sessionKey } from "./secret";
import { extraConfirmationOn } from "./security-settings";
import { startSession } from "./session";
import { generateTotpSecret, matchTotp, otpauthUri } from "./totp";
import { applySignInProfile, type SignInProfile } from "./userNames";

export const CHALLENGE_TTL = 5 * 60;
export const CONFIRM_WINDOW = 10 * 60;
const CHALLENGE_ATTEMPTS = 5;
const RECOVERY_CODES = 10;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const FAILURE_LIMIT = 10;
const FAILURE_WINDOW = 15 * 60 * 1000;
const failures = new Map<number, { count: number; until: number }>();

function lockedOut(userId: number) {
  const entry = failures.get(userId);
  if (!entry) return false;
  if (entry.until <= Date.now()) {
    failures.delete(userId);
    return false;
  }
  return entry.count >= FAILURE_LIMIT;
}

function noteResult(userId: number, ok: boolean) {
  if (ok) return ok;
  const entry = failures.get(userId);
  if (entry && entry.until > Date.now()) entry.count++;
  else failures.set(userId, { count: 1, until: Date.now() + FAILURE_WINDOW });
  if (failures.size > 10_000) failures.clear();
  return ok;
}

interface TotpRow {
  totp_secret_cipher: string;
  totp_pending_cipher: string;
  totp_enabled: number;
  totp_last_step: number;
  password_hash: string;
}

const findTotp = db.query<TotpRow>(
  `SELECT totp_secret_cipher, totp_pending_cipher, totp_enabled, totp_last_step, password_hash
   FROM users WHERE id = ?`,
);
const savePending = db.query("UPDATE users SET totp_pending_cipher = ? WHERE id = ?");
const enableTotp = db.query(
  `UPDATE users SET totp_secret_cipher = totp_pending_cipher, totp_pending_cipher = '',
     totp_enabled = 1, totp_last_step = ?
   WHERE id = ? AND totp_pending_cipher = ?`,
);
const disableTotp = db.query(
  `UPDATE users SET totp_secret_cipher = '', totp_pending_cipher = '', totp_enabled = 0,
     totp_last_step = 0
   WHERE id = ?`,
);
const claimStep = db.query<{ id: number }>(
  "UPDATE users SET totp_last_step = ? WHERE id = ? AND totp_last_step < ? RETURNING id",
);
const clearRecovery = db.query("DELETE FROM recovery_codes WHERE user_id = ?");
const insertRecovery = db.query("INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)");
const useRecovery = db.query<{ id: number }>(
  `UPDATE recovery_codes SET used_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE user_id = ? AND code_hash = ? AND used_at IS NULL RETURNING id`,
);
const countRecovery = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL",
);
const insertChallenge = db.query(
  `INSERT INTO two_factor_challenges
     (id, user_id, expected_hash, expires_at, profile_name, profile_avatar, profile_source, source)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
);
const bumpChallenge = db.query<{
  user_id: number;
  expected_hash: string | null;
  attempts: number;
  profile_name: string | null;
  profile_avatar: string | null;
  profile_source: string | null;
  source: string;
}>(
  `UPDATE two_factor_challenges SET attempts = attempts + 1
   WHERE id = ? AND expires_at > ?
   RETURNING user_id, expected_hash, attempts, profile_name, profile_avatar, profile_source,
     source`,
);
const dropChallenge = db.query("DELETE FROM two_factor_challenges WHERE id = ?");
const pruneChallenges = db.query("DELETE FROM two_factor_challenges WHERE expires_at < ?");
const dropUserChallenges = db.query("DELETE FROM two_factor_challenges WHERE user_id = ?");
const confirmSession = db.query(
  "UPDATE sessions SET confirmed_at = ? WHERE id = ? AND user_id = ?",
);
const checkSession = db.query(
  "UPDATE sessions SET confirmed_at = ?, identity_checked_at = ? WHERE id = ? AND user_id = ?",
);
const sessionCheckedAt = db.query<{ identity_checked_at: number }>(
  "SELECT identity_checked_at FROM sessions WHERE id = ?",
);
const sessionConfirmedAt = db.query<{ confirmed_at: number }>(
  "SELECT confirmed_at FROM sessions WHERE id = ?",
);
const sessionTimes = db.query<{ created_at: number; identity_checked_at: number }>(
  "SELECT created_at, identity_checked_at FROM sessions WHERE id = ?",
);

const now = () => Math.floor(Date.now() / 1000);

function normalizeRecovery(code: string) {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function recoveryCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const chars = [...bytes].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
  return `${chars.slice(0, 5)}-${chars.slice(5)}`;
}

async function issueRecoveryCodes(userId: number) {
  const codes = Array.from({ length: RECOVERY_CODES }, recoveryCode);
  await db.transaction(async () => {
    await clearRecovery.run(userId);
    for (const code of codes) await insertRecovery.run(userId, hashSecret(normalizeRecovery(code)));
  });
  return codes;
}

export async function twoFactorState(userId: number) {
  const row = await findTotp.get(userId);
  return {
    enabled: row?.totp_enabled === 1,
    available: Boolean(row?.password_hash),
    recoveryCodesLeft: row?.totp_enabled === 1 ? ((await countRecovery.get(userId))?.n ?? 0) : 0,
  };
}

export async function hasTwoFactor(userId: number) {
  return (await findTotp.get(userId))?.totp_enabled === 1;
}

export async function startSetup(userId: number, issuer: string, account: string) {
  const secret = generateTotpSecret();
  await savePending.run(encryptSecret(secret), userId);
  return { secret, uri: otpauthUri(issuer, account, secret) };
}

export async function finishSetup(userId: number, code: string): Promise<string[] | null> {
  if (lockedOut(userId)) return null;
  const row = await findTotp.get(userId);
  if (!row?.totp_pending_cipher || row.totp_enabled === 1) return null;
  const step = await matchTotp(decryptSecret(row.totp_pending_cipher), code);
  if (!noteResult(userId, step !== null) || step === null) return null;
  const enabled = await enableTotp.run(step, userId, row.totp_pending_cipher);
  if (!enabled.changes) return null;
  return issueRecoveryCodes(userId);
}

export async function turnOffTwoFactor(userId: number) {
  await db.transaction(async () => {
    await disableTotp.run(userId);
    await clearRecovery.run(userId);
    await dropUserChallenges.run(userId);
  });
}

export async function newRecoveryCodes(userId: number) {
  return issueRecoveryCodes(userId);
}

export async function verifySecondFactor(userId: number, code: string): Promise<boolean> {
  if (lockedOut(userId)) return false;
  return noteResult(userId, await checkSecondFactor(userId, code));
}

async function checkSecondFactor(userId: number, code: string): Promise<boolean> {
  const row = await findTotp.get(userId);
  if (!row || row.totp_enabled !== 1 || !row.totp_secret_cipher) return false;
  const clean = code.replace(/\s/g, "");
  if (/^\d{6}$/.test(clean)) {
    const step = await matchTotp(
      decryptSecret(row.totp_secret_cipher),
      clean,
      Number(row.totp_last_step),
    );
    if (step === null) return false;
    return Boolean(await claimStep.get(step, userId, step));
  }
  const normalized = normalizeRecovery(clean);
  if (normalized.length !== 10) return false;
  return Boolean(await useRecovery.get(userId, hashSecret(normalized)));
}

export async function beginSignIn(
  c: Context<AppEnv>,
  userId: number,
  expectedHash?: string,
  source: "" | "app" = "",
  profile?: SignInProfile,
): Promise<"session" | "challenge" | "blocked"> {
  if (await hasTwoFactor(userId)) {
    const token = randomToken();
    await pruneChallenges.run(now());
    await insertChallenge.run(
      hashSecret(token),
      userId,
      expectedHash ?? null,
      now() + CHALLENGE_TTL,
      profile?.name ?? null,
      profile?.avatarUrl ?? null,
      profile?.source ?? null,
      source,
    );
    setCookieSafe(c, "tfa", token, CHALLENGE_TTL);
    return "challenge";
  }
  if (!(await startSession(c, userId, expectedHash, source))) return "blocked";
  if (profile) await applySignInProfile(userId, profile);
  return "session";
}

const challengeOwner = db.query<{ user_id: number }>(
  "SELECT user_id FROM two_factor_challenges WHERE id = ? AND expires_at > ?",
);

export async function challengeUserId(c: Context<AppEnv>): Promise<number | null> {
  const token = getCookie(c, "tfa");
  if (!token) return null;
  return (await challengeOwner.get(hashSecret(token), now()))?.user_id ?? null;
}

export function finishChallenge(c: Context<AppEnv>, code: string) {
  return finishChallengeWith(c, (userId) => verifySecondFactor(userId, code));
}

export async function finishChallengeWith(
  c: Context<AppEnv>,
  check: (userId: number) => Promise<boolean>,
): Promise<"session" | "invalid" | "expired"> {
  const token = getCookie(c, "tfa");
  if (!token) return "expired";
  const id = hashSecret(token);
  const challenge = await bumpChallenge.get(id, now());
  if (!challenge || challenge.attempts > CHALLENGE_ATTEMPTS) {
    await dropChallenge.run(id);
    deleteCookie(c, "tfa", { path: "/" });
    return "expired";
  }
  if (!(await check(challenge.user_id))) return "invalid";
  await dropChallenge.run(id);
  deleteCookie(c, "tfa", { path: "/" });
  const started = await startSession(
    c,
    challenge.user_id,
    challenge.expected_hash ?? undefined,
    challenge.source === "app" ? "app" : "",
  );
  if (!started) return "expired";
  if (challenge.profile_name !== null) {
    await applySignInProfile(challenge.user_id, {
      name: challenge.profile_name,
      avatarUrl: challenge.profile_avatar,
      source: challenge.profile_source === "app" ? "app" : "provider",
    });
  }
  return "session";
}

export async function markConfirmed(c: Context<AppEnv>) {
  const sid = getCookie(c, "sid");
  const user = c.get("user");
  if (sid && user) await confirmSession.run(now(), sessionKey(sid), user.id);
}

export async function confirmIdentity(
  c: Context<AppEnv>,
  input: { code?: string; password?: string },
): Promise<boolean> {
  const user = c.get("user");
  if (!user) return false;
  const row = await findTotp.get(user.id);
  if (!row) return false;
  let ok = true;
  if (row.totp_enabled === 1) {
    ok = Boolean(input.code) && (await verifySecondFactor(user.id, input.code ?? ""));
  } else if (row.password_hash) {
    ok =
      !lockedOut(user.id) &&
      noteResult(
        user.id,
        Boolean(input.password) &&
          (await Bun.password.verify(input.password ?? "", row.password_hash)),
      );
  }
  if (ok) {
    const sid = getCookie(c, "sid");
    if (sid) await checkSession.run(now(), now(), sessionKey(sid), user.id);
  }
  return ok;
}

export async function stepUpError(c: Context<AppEnv>) {
  if (c.get("apiKeyId") !== null) return null;
  const user = c.get("user");
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const row = await findTotp.get(user.id);
  const method = row?.totp_enabled === 1 ? "code" : row?.password_hash ? "password" : null;
  if (!method) return null;
  const sid = getCookie(c, "sid");
  const confirmed = sid ? ((await sessionConfirmedAt.get(sessionKey(sid)))?.confirmed_at ?? 0) : 0;
  if (now() - Number(confirmed) <= CONFIRM_WINDOW) return null;
  return c.json({ error: "Confirm it's you to continue.", code: "confirm_required", method }, 403);
}

export async function optionalStepUpError(c: Context<AppEnv>, action: ExtraConfirmation) {
  if (c.get("apiKeyId") !== null) return null;
  if (!(await extraConfirmationOn(action))) return null;
  return stepUpError(c);
}

export async function identityCheckError(c: Context<AppEnv>) {
  const user = c.get("user");
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const row = await findTotp.get(user.id);
  const method = row?.totp_enabled === 1 ? "code" : row?.password_hash ? "password" : null;
  if (!method) {
    return c.json({ error: "Set a password on this page before you add a passkey." }, 400);
  }
  const sid = getCookie(c, "sid");
  const checked = sid
    ? ((await sessionCheckedAt.get(sessionKey(sid)))?.identity_checked_at ?? 0)
    : 0;
  if (now() - Number(checked) <= CONFIRM_WINDOW) return null;
  return c.json({ error: "Confirm it's you to continue.", code: "confirm_required", method }, 403);
}

export async function deletionCheckError(c: Context<AppEnv>) {
  const user = c.get("user");
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const row = await findTotp.get(user.id);
  const method = row?.totp_enabled === 1 ? "code" : row?.password_hash ? "password" : null;
  const sid = getCookie(c, "sid");
  const times = sid ? await sessionTimes.get(sessionKey(sid)) : undefined;
  const recent = (at: number | undefined) => now() - Number(at ?? 0) <= CONFIRM_WINDOW;
  if (recent(times?.created_at)) return null;
  if (method && recent(times?.identity_checked_at)) return null;
  if (method) {
    return c.json(
      { error: "Confirm it's you to continue.", code: "confirm_required", method },
      403,
    );
  }
  return c.json(
    {
      error: "Sign out, then sign in again to delete your account. It has to be a fresh sign-in.",
      code: "reauth_required",
    },
    403,
  );
}
