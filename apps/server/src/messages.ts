import type { Permission } from "@usercue/shared";
import { db } from "./db";
import { addNotification } from "./inbox";
import { hasPermission } from "./roles";
import { userSeesPostSql } from "./visibility";

export type MessageKind = "message" | "removal";

interface MessageRow {
  id: number;
  kind: MessageKind;
  subject: string;
  body: string;
  sender_name: string;
  sender_avatar: string;
  post_id: number | null;
  post_title: string;
  post_exists: boolean;
  post_visible: boolean;
  read_at: number | null;
  created_at: number;
}

const insertMessage = db.query<{ id: number }>(
  `INSERT INTO messages (user_id, sender_id, sender_name, kind, subject, body, post_id, post_title)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
);
const listMessages = db.query<MessageRow>(
  `SELECT m.id, m.kind, m.subject, m.body, m.sender_name, COALESCE(s.avatar_url, '') AS sender_avatar,
          m.post_id, m.post_title, (p.id IS NOT NULL) AS post_exists,
          ${userSeesPostSql("m.post_id", "m.user_id")} AS post_visible, m.read_at, m.created_at
   FROM messages m
   LEFT JOIN users s ON s.id = m.sender_id
   LEFT JOIN posts p ON p.id = m.post_id
   WHERE m.user_id = ?
   ORDER BY m.created_at DESC, m.id DESC
   LIMIT 100`,
);
const countUnread = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM messages WHERE user_id = ? AND read_at IS NULL",
);
const markRead = db.query(
  "UPDATE messages SET read_at = EXTRACT(EPOCH FROM NOW())::BIGINT WHERE user_id = ? AND read_at IS NULL",
);
const markNoticesRead = db.query(
  `UPDATE notifications SET read_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE user_id = ? AND kind = 'message' AND read_at IS NULL`,
);
const removeMessage = db.query<{ id: number }>(
  "DELETE FROM messages WHERE id = ? AND user_id = ? RETURNING id",
);
const pruneMessages = db.query(
  `DELETE FROM messages WHERE user_id = ? AND id NOT IN (
     SELECT id FROM messages WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100
   )`,
);

export function canMessage(
  user: { suspended?: boolean; permissions: Permission[] } | null | undefined,
) {
  return Boolean(
    user &&
      !user.suspended &&
      (hasPermission(user.permissions, "manage_users") ||
        hasPermission(user.permissions, "delete_posts")),
  );
}

export async function sendMessage(message: {
  userId: number;
  sender: { id: number | null; name: string; avatar?: string | null };
  kind?: MessageKind;
  subject: string;
  body: string;
  post?: { id: number; title: string } | null;
}) {
  const row = await insertMessage.get(
    message.userId,
    message.sender.id,
    message.sender.name,
    message.kind ?? "message",
    message.subject,
    message.body,
    message.post?.id ?? null,
    message.post?.title ?? "",
  );
  if (!row) return null;
  await pruneMessages.run(message.userId, message.userId);
  await addNotification({
    userId: message.userId,
    kind: "message",
    actorName: message.sender.name,
    actorAvatar: message.sender.avatar ?? "",
    title: message.subject,
    excerpt: message.body.replace(/\s+/g, " ").slice(0, 140),
    path: `/messages#message-${row.id}`,
  });
  return row.id;
}

export async function userMessages(userId: number) {
  const rows = await listMessages.all(userId);
  // A post the person can no longer see is left off, so its title doesn't leak. A deleted post
  // keeps the title saved when the message was sent, which they could see then.
  const showPost = (row: MessageRow) => row.post_id && (row.post_visible || !row.post_exists);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    subject: row.subject,
    body: row.body,
    senderName: row.sender_name,
    senderAvatar: row.sender_avatar || null,
    post: showPost(row)
      ? { id: row.post_id, title: row.post_title, exists: row.post_exists }
      : null,
    read: row.read_at !== null,
    createdAt: row.created_at,
  }));
}

export async function unreadMessages(userId: number) {
  return (await countUnread.get(userId))?.n ?? 0;
}

export async function readMessages(userId: number) {
  await markRead.run(userId);
  await markNoticesRead.run(userId);
}

export async function deleteMessage(id: number, userId: number) {
  return Boolean(await removeMessage.get(id, userId));
}
