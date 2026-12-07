import type { Context } from "hono";
import { db } from "./db";
import { type AppEnv, randomToken, SESSION_TTL, setCookieSafe } from "./middleware";
import { sessionKey } from "./secret";
import { claimVotes } from "./voting";

const activeUser = db.query<{ password_hash: string }>(
  "SELECT password_hash FROM users WHERE id = ? AND suspended = 0 FOR NO KEY UPDATE",
);
const insert = db.query(
  "INSERT INTO sessions (id, user_id, expires_at, confirmed_at) VALUES (?, ?, ?, ?)",
);

export async function startSession(c: Context<AppEnv>, userId: number, expectedHash?: string) {
  const token = randomToken();
  const created = await db.transaction(async () => {
    const user = await activeUser.get(userId);
    if (!user || (expectedHash !== undefined && user.password_hash !== expectedHash)) return false;
    const now = Math.floor(Date.now() / 1000);
    await insert.run(sessionKey(token), userId, now + SESSION_TTL, now);
    return true;
  });
  if (!created) return false;
  await claimVotes(c.get("visitorId"), userId);
  setCookieSafe(c, "sid", token, SESSION_TTL);
  return true;
}
