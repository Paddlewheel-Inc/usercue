import type { Context } from "hono";
import { completePendingLink } from "./appLink";
import { db } from "./db";
import { type AppEnv, randomToken, SESSION_TTL, setCookieSafe } from "./middleware";
import { sessionKey } from "./secret";
import { claimVotes } from "./voting";

export const EMBED_SESSION_TTL = 60 * 60 * 24;

const activeUser = db.query<{ password_hash: string }>(
  "SELECT password_hash FROM users WHERE id = ? AND suspended = 0 FOR NO KEY UPDATE",
);
const insert = db.query(
  "INSERT INTO sessions (id, user_id, expires_at, confirmed_at, source) VALUES (?, ?, ?, ?, ?)",
);
const deleteExpired = db.query("DELETE FROM sessions WHERE expires_at <= ?");

async function createSession(
  userId: number,
  ttl: number,
  source: "" | "app" | "embed",
  expectedHash?: string,
) {
  const token = randomToken();
  const created = await db.transaction(async () => {
    const user = await activeUser.get(userId);
    if (!user || (expectedHash !== undefined && user.password_hash !== expectedHash)) return false;
    const now = Math.floor(Date.now() / 1000);
    await insert.run(sessionKey(token), userId, now + ttl, source ? 0 : now, source);
    return true;
  });
  return created ? token : null;
}

export async function startSession(
  c: Context<AppEnv>,
  userId: number,
  expectedHash?: string,
  source: "" | "app" = "",
) {
  const token = await createSession(userId, SESSION_TTL, source, expectedHash);
  if (!token) return false;
  await claimVotes(c.get("visitorId"), userId);
  setCookieSafe(c, "sid", token, SESSION_TTL);
  if (!source) await completePendingLink(c, userId);
  return true;
}

export async function startEmbedSession(c: Context<AppEnv>, userId: number) {
  const token = await createSession(userId, EMBED_SESSION_TTL, "embed");
  if (!token) return null;
  await claimVotes(c.get("visitorId"), userId);
  return token;
}

// Requests only accept sessions that expire after now, so expired rows can go.
export async function pruneSessions(now = Math.floor(Date.now() / 1000)) {
  await deleteExpired.run(now);
}
