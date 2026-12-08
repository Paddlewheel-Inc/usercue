import { db } from "./db";

/** People count as online for five minutes after their last request. */
export const ONLINE_WINDOW_SECONDS = 5 * 60;
const WRITE_EVERY_MS = 60_000;
const MAX_TRACKED = 10_000;

const readWorkspace = db.query<{ online_indicators: number }>(
  "SELECT online_indicators FROM workspace WHERE id = 1",
);
const writeWorkspace = db.query("UPDATE workspace SET online_indicators = ? WHERE id = 1");
const touch = db.query(
  "UPDATE users SET last_seen_at = EXTRACT(EPOCH FROM NOW())::BIGINT WHERE id = ? AND show_online = 1",
);
const readShow = db.query<{ show_online: number }>("SELECT show_online FROM users WHERE id = ?");
const writeShow = db.query(
  `UPDATE users SET show_online = ?,
     last_seen_at = CASE WHEN ? = 1 THEN EXTRACT(EPOCH FROM NOW())::BIGINT ELSE NULL END
   WHERE id = ?`,
);
const findOnline = db.query<{ id: number }>(
  `SELECT u.id FROM users u
   WHERE u.id IN (SELECT value::int FROM jsonb_array_elements_text($ids::text::jsonb))
     AND u.show_online = 1 AND u.profile_hidden = 0 AND u.suspended = 0
     AND u.last_seen_at >= EXTRACT(EPOCH FROM NOW())::BIGINT - $window::int
   ORDER BY u.id`,
);

const lastWrite = new Map<number, number>();

/** Records activity for people who chose to show when they're online, at most once a minute. */
export function notePresence(userId: number) {
  const now = Date.now();
  if (now - (lastWrite.get(userId) ?? 0) < WRITE_EVERY_MS) return;
  if (lastWrite.size >= MAX_TRACKED) lastWrite.clear();
  lastWrite.set(userId, now);
  touch.run(userId).catch(() => lastWrite.delete(userId));
}

export async function onlineIndicatorsEnabled() {
  return ((await readWorkspace.get())?.online_indicators ?? 1) === 1;
}

export async function setOnlineIndicators(enabled: boolean) {
  await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
  await writeWorkspace.run(enabled ? 1 : 0);
}

export async function showsOnline(userId: number) {
  return (await readShow.get(userId))?.show_online === 1;
}

export async function setShowsOnline(userId: number, show: boolean) {
  await writeShow.run(show ? 1 : 0, show ? 1 : 0, userId);
  lastWrite.set(userId, Date.now());
}

export async function onlineAmong(ids: number[]): Promise<number[]> {
  if (!ids.length || !(await onlineIndicatorsEnabled())) return [];
  const rows = await findOnline.all({
    ids: JSON.stringify([...new Set(ids)]),
    window: ONLINE_WINDOW_SECONDS,
  });
  return rows.map((row) => row.id);
}
