import { db } from "./db";
import { randomToken } from "./middleware";
import { isActiveOwner } from "./primary-owner";
import { hashSecret } from "./secret";

export const RESET_TTL = 60 * 60;

interface ResetRow {
  id: number;
  user_id: number;
  created_by: number | null;
  from_console: number;
  email: string | null;
  permissions: string | null;
}

const clearPending = db.query("DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL");
const insertReset = db.query(
  "INSERT INTO password_resets (token_hash, user_id, created_by, expires_at, from_console) VALUES (?, ?, ?, ?, ?)",
);
const findReset = db.query<ResetRow>(
  `SELECT p.id, p.user_id, p.created_by, p.from_console, u.email,
          COALESCE((
            SELECT jsonb_agg(DISTINCT perm)
            FROM user_roles ur JOIN roles r ON r.id = ur.role_id
            CROSS JOIN LATERAL jsonb_array_elements_text(r.permissions::jsonb) AS perm
            WHERE ur.user_id = u.id
          ), '[]'::jsonb)::text AS permissions
   FROM password_resets p
   JOIN users u ON u.id = p.user_id
   WHERE p.token_hash = ? AND p.used_at IS NULL AND p.expires_at > ? AND u.suspended = 0`,
);
const claimReset = db.query<{ user_id: number }>(
  `UPDATE password_resets SET used_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ? AND used_at IS NULL AND expires_at > ?
   RETURNING user_id`,
);
const setPassword = db.query("UPDATE users SET password_hash = ? WHERE id = ?");
const endSessions = db.query("DELETE FROM sessions WHERE user_id = ?");
const removePasskeys = db.query("DELETE FROM passkeys WHERE user_id = ?");
const pruneExpired = db.query("DELETE FROM password_resets WHERE expires_at < ?");

const now = () => Math.floor(Date.now() / 1000);

export async function createResetToken(
  userId: number,
  createdBy: number | null,
  ttl: number = RESET_TTL,
  fromConsole = false,
) {
  const token = randomToken(32);
  await db.transaction(async () => {
    await pruneExpired.run(now() - RESET_TTL);
    await clearPending.run(userId);
    await insertReset.run(hashSecret(token), userId, createdBy, now() + ttl, fromConsole ? 1 : 0);
  });
  return token;
}

export async function lookupReset(token: string) {
  if (!token || token.length > 200) return undefined;
  const row = await findReset.get(hashSecret(token), now());
  if (!row) return undefined;
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email ?? "",
    byOwner:
      row.from_console === 1 || (row.created_by !== null && (await isActiveOwner(row.created_by))),
    staff: (JSON.parse(row.permissions ?? "[]") as string[]).includes("dashboard"),
  };
}

export async function completeReset(resetId: number, passwordHash: string) {
  return db.transaction(async () => {
    const claimed = await claimReset.get(resetId, now());
    if (!claimed) return false;
    await setPassword.run(passwordHash, claimed.user_id);
    await endSessions.run(claimed.user_id);
    await removePasskeys.run(claimed.user_id);
    await clearPending.run(claimed.user_id);
    return true;
  });
}

export function resetUrl(origin: string, token: string) {
  return `${origin}/reset-password/${token}`;
}
