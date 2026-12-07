import { AUTO_ARCHIVE_MAX_DAYS } from "@usercue/shared";
import { db } from "./db";

const DAY = 86_400;

const readDays = db.query<{ auto_archive_days: number }>(
  "SELECT auto_archive_days FROM workspace WHERE id = 1",
);
const writeDays = db.query("UPDATE workspace SET auto_archive_days = ? WHERE id = 1");
const archiveOne = db.query(
  `UPDATE posts
   SET archived_at = EXTRACT(EPOCH FROM NOW())::BIGINT, pinned_at = NULL
   WHERE id = ? AND archived_at IS NULL`,
);
const unarchiveOne = db.query(
  `UPDATE posts
   SET archived_at = NULL, unarchived_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ?`,
);
const archiveDue = db.query<{ id: number }>(
  `WITH due AS (
     SELECT p.id
     FROM posts p
     JOIN workflow_statuses s ON s.id = p.status
     CROSS JOIN LATERAL (
       SELECT COALESCE(MAX(sc.created_at), p.created_at) AS reached_at
       FROM status_changes sc
       WHERE sc.post_id = p.id AND sc.status = p.status
     ) AS reached
     WHERE p.archived_at IS NULL
       AND p.pinned_at IS NULL
       AND s.category IN ('complete', 'closed')
       AND reached.reached_at <= $cutoff::bigint
       AND (p.unarchived_at IS NULL OR p.unarchived_at < reached.reached_at)
     ORDER BY p.id
     LIMIT 500
   )
   UPDATE posts SET archived_at = $now::bigint
   WHERE id IN (SELECT id FROM due)
   RETURNING id`,
);

export async function autoArchiveDays(): Promise<number> {
  return (await readDays.get())?.auto_archive_days ?? 0;
}

export async function setAutoArchiveDays(days: number): Promise<void> {
  await writeDays.run(Math.max(0, Math.min(AUTO_ARCHIVE_MAX_DAYS, Math.floor(days))));
}

export async function archivePost(id: number): Promise<void> {
  await archiveOne.run(id);
}

export async function unarchivePost(id: number): Promise<void> {
  await unarchiveOne.run(id);
}

export async function runAutoArchive(now = Math.floor(Date.now() / 1000)): Promise<number> {
  const days = await autoArchiveDays();
  if (days <= 0) return 0;
  const rows = await archiveDue.all({ cutoff: now - days * DAY, now });
  return rows.length;
}
