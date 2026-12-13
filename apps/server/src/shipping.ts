import { db } from "./db";
import { followAudienceSql } from "./followers";
import { KEEP_PER_USER } from "./inbox";
import { emailEnabled, sendShippedEmail } from "./mail";
import { sendNotice } from "./mailpolicy";
import { emailOrigin } from "./origin";
import { unsubscribeLinks } from "./unsubscribe";
import { notifyVotersEnabled } from "./workspace";

const findShipped = db.query<{ title: string; status_name: string }>(
  `SELECT p.title, s.name AS status_name FROM posts p JOIN workflow_statuses s ON s.id = p.status
   WHERE p.id = ? AND s.category = 'complete' FOR KEY SHARE OF p`,
);
const claimNotice = db.query<{ post_id: number }>(
  "INSERT INTO post_notices (post_id, kind) VALUES (?, 'shipped') ON CONFLICT DO NOTHING RETURNING post_id",
);
const audience = `FROM users u WHERE ${followAudienceSql("$post::int")}`;
const notifyAudience = db.query(
  `INSERT INTO notifications (user_id, kind, actor_name, title, excerpt, path)
   SELECT u.id, 'shipped', '', $title, $status, $path ${audience}`,
);
const pruneAudience = db.query(
  `DELETE FROM notifications n USING (SELECT u.id ${audience}) a
   CROSS JOIN LATERAL (SELECT id FROM notifications WHERE user_id = a.id
     ORDER BY created_at DESC, id DESC OFFSET $keep::int) old
   WHERE n.id = old.id`,
);
const queueEmails = db.query(
  `INSERT INTO announcement_deliveries (user_id, post_id, body)
   SELECT u.id, $post::int, $body ${audience} AND u.email_updates = 1 AND u.email <> ''`,
);

export async function queueShipped(
  postId: number,
  requestOrigin: string,
  path = `/post/${postId}`,
): Promise<boolean> {
  const post = await findShipped.get(postId);
  if (!post || !(await notifyVotersEnabled()) || !(await claimNotice.get(postId))) return false;
  await notifyAudience.run({ post: postId, title: post.title, status: post.status_name, path });
  await pruneAudience.run({ post: postId, keep: KEEP_PER_USER });
  const origin = emailOrigin(requestOrigin);
  if (origin && (await emailEnabled())) {
    await queueEmails.run({
      post: postId,
      body: JSON.stringify({ title: post.title, statusName: post.status_name, origin, path }),
    });
  }
  return true;
}

const recipient = db.query<{ email: string }>(
  "SELECT email FROM users WHERE id = ? AND email_updates = 1 AND suspended = 0 AND email <> ''",
);

export async function deliverShippedEmail(userId: number, postId: number, body: string) {
  const voter = await recipient.get(userId);
  if (!voter || !(await notifyVotersEnabled()) || !(await emailEnabled())) return;
  const { origin, title, statusName, path } = JSON.parse(body);
  const url = `${origin}${typeof path === "string" && path.startsWith("/post/") ? path : `/post/${postId}`}`;
  const result = await sendNotice({
    kind: "shipped",
    userId,
    item: { title, url, note: `Moved to ${statusName}` },
    send: () =>
      sendShippedEmail({
        to: voter.email,
        title,
        statusName,
        url,
        accountUrl: `${origin}/account`,
        unsubscribe: unsubscribeLinks(origin, userId, "updates"),
      }),
  });
  if (result.outcome === "failed") {
    throw new Error(result.error || "Email provider did not accept the message");
  }
}
