import { db } from "./db";

export const KEEP_PER_USER = 100;

export interface NewNotification {
  userId: number;
  kind: "mention" | "role" | "shipped" | "task" | "report" | "approval" | "message";
  actorName?: string;
  actorAvatar?: string;
  roleName?: string;
  title: string;
  excerpt?: string;
  path: string;
}

const insertNotification = db.query(
  `INSERT INTO notifications (user_id, kind, actor_name, actor_avatar, role_name, title, excerpt, path)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
);
const pruneNotifications = db.query(
  `DELETE FROM notifications
   WHERE user_id = ?
     AND id NOT IN (
       SELECT id FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?
     )`,
);

const pruneAudience = db.query(
  `DELETE FROM notifications n
   USING (SELECT DISTINCT value::int AS id FROM jsonb_array_elements_text($ids::text::jsonb)) a
   CROSS JOIN LATERAL (SELECT id FROM notifications WHERE user_id = a.id
     ORDER BY created_at DESC, id DESC OFFSET $keep::int) old
   WHERE n.id = old.id`,
);

export async function addNotification(notification: NewNotification) {
  await insertNotification.run(
    notification.userId,
    notification.kind,
    notification.actorName ?? "",
    notification.actorAvatar ?? "",
    notification.roleName ?? "",
    notification.title,
    notification.excerpt ?? "",
    notification.path,
  );
  await pruneNotifications.run(notification.userId, notification.userId, KEEP_PER_USER);
}

// One statement for a whole audience, so a status change does not run a DELETE per recipient.
export async function pruneInboxes(userIds: number[]) {
  if (!userIds.length) return;
  await pruneAudience.run({ ids: JSON.stringify(userIds), keep: KEEP_PER_USER });
}
