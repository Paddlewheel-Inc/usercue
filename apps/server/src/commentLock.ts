import { db } from "./db";

export type CommentLock = "staff" | "closed" | null;

export const commentLockSql = (post: string) => `CASE
    WHEN ${post}.comments_locked = 1 THEN 'staff'
    WHEN EXISTS (SELECT 1 FROM workspace WHERE id = 1 AND lock_closed_comments = 1)
      AND ${post}.status IN (SELECT id FROM workflow_statuses WHERE category = 'closed') THEN 'closed'
  END`;

const readLock = db.query<{ lock: CommentLock }>(
  `SELECT ${commentLockSql("p")} AS lock FROM posts p WHERE p.id = ?`,
);
const readLockClosed = db.query<{ lock_closed_comments: number }>(
  "SELECT lock_closed_comments FROM workspace WHERE id = 1",
);
const writeLockClosed = db.query("UPDATE workspace SET lock_closed_comments = ? WHERE id = 1");

export async function commentLock(postId: number): Promise<CommentLock> {
  return (await readLock.get(postId))?.lock ?? null;
}

export async function lockClosedComments(): Promise<boolean> {
  return (await readLockClosed.get())?.lock_closed_comments === 1;
}

export async function setLockClosedComments(on: boolean) {
  await writeLockClosed.run(on ? 1 : 0);
}
