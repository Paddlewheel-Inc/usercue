import { stripHtml } from "@usercue/shared";
import { db } from "./db";
import { KEEP_PER_USER } from "./inbox";
import {
  emailEnabled,
  emailPage,
  escapeHtml,
  plainSubject,
  preferencesFooter,
  safeHttpUrl,
  sendEmail,
} from "./mail";
import { sendNotice } from "./mailpolicy";
import { emailOrigin } from "./origin";
import { unsubscribeLinks } from "./unsubscribe";
import { userSeesPostSql } from "./visibility";
import { workflowName } from "./workflow";
import { notifyVotersEnabled } from "./workspace";

export type FollowSource = "author" | "vote" | "comment" | "manual";

export const followAudienceSql = (post: string) => `u.suspended = 0 AND (
  EXISTS (SELECT 1 FROM post_followers f WHERE f.post_id = ${post} AND f.user_id = u.id AND f.following = 1)
  OR (EXISTS (SELECT 1 FROM votes v WHERE v.post_id = ${post} AND v.user_id = u.id)
    AND NOT EXISTS (SELECT 1 FROM post_followers f WHERE f.post_id = ${post} AND f.user_id = u.id)))
  AND ${userSeesPostSql(post, "u.id")}`;

const setFollow = db.query(
  `INSERT INTO post_followers (post_id, user_id, following, source) VALUES (?, ?, ?, 'manual')
   ON CONFLICT (post_id, user_id) DO UPDATE SET following = EXCLUDED.following, source = 'manual'`,
);
const addAutoFollow = db.query(
  `INSERT INTO post_followers (post_id, user_id, following, source) VALUES (?, ?, 1, ?)
   ON CONFLICT (post_id, user_id) DO NOTHING`,
);
// a follow that started with a vote stays when the vote is removed once the person also posted
const promoteVoteFollow = db.query(
  `UPDATE post_followers SET source = ?
   WHERE post_id = ? AND user_id = ? AND following = 1 AND source = 'vote'`,
);
const dropVoteFollow = db.query(
  "DELETE FROM post_followers WHERE post_id = ? AND user_id = ? AND source = 'vote'",
);
const readFollowing = db.query<{ following: boolean }>(
  `SELECT EXISTS (SELECT 1 FROM users u WHERE u.id = $user AND ${followAudienceSql("$post")}) AS following`,
);
const postExists = db.query<{ id: number }>("SELECT id FROM posts WHERE id = ?");

export async function followPost(postId: number, userId: number, following: boolean) {
  if (!(await postExists.get(postId))) return false;
  await setFollow.run(postId, userId, following ? 1 : 0);
  return true;
}

export async function autoFollow(postId: number, userId: number | null, source: FollowSource) {
  if (userId === null) return;
  await addAutoFollow.run(postId, userId, source);
  if (source !== "vote") await promoteVoteFollow.run(source, postId, userId);
}

export async function noteVoteChange(postId: number, userId: number | null, voted: boolean) {
  if (userId === null) return;
  if (voted) await autoFollow(postId, userId, "vote");
  else await dropVoteFollow.run(postId, userId);
}

export async function isFollowing(postId: number, userId: number): Promise<boolean> {
  return Boolean((await readFollowing.get({ post: postId, user: userId }))?.following);
}

export type NoticeKind = "status" | "comment";

interface NoticeBody {
  kind: NoticeKind;
  origin: string;
  title: string;
  statusName?: string;
  actorName?: string;
  excerpt?: string;
  path: string;
}

const findPost = db.query<{ title: string; category: string }>(
  `SELECT p.title, s.category FROM posts p JOIN workflow_statuses s ON s.id = p.status
   WHERE p.id = ? FOR KEY SHARE OF p`,
);

const insertNotices = db.query<{ user_id: number }>(
  `INSERT INTO notifications (user_id, kind, actor_name, actor_avatar, title, excerpt, path)
   SELECT u.id, $kind, $actor, $avatar, $title, $excerpt, $path FROM users u
   WHERE ${followAudienceSql("$post::int")}
     AND ($skip::int IS NULL OR u.id <> $skip::int)
     AND ($dedupe::int = 0
       OR NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id AND n.path = $path))
   RETURNING user_id`,
);
const pruneUser = db.query(
  `DELETE FROM notifications
   WHERE user_id = $user AND id NOT IN (
     SELECT id FROM notifications WHERE user_id = $user ORDER BY created_at DESC, id DESC LIMIT $keep::int
   )`,
);
const queueEmail = db.query(
  `INSERT INTO announcement_deliveries (user_id, post_id, body)
   SELECT u.id, $post::int, $body FROM users u
   WHERE u.id = ANY (SELECT value::int FROM jsonb_array_elements_text($ids::text::jsonb))
     AND u.email_updates = 1 AND u.email <> ''`,
);

async function fanOut(
  postId: number,
  notice: Omit<NoticeBody, "origin"> & { avatar?: string; skip: number | null },
  requestOrigin: string,
) {
  const rows = await insertNotices.all({
    post: postId,
    kind: notice.kind,
    actor: notice.actorName ?? "",
    avatar: notice.avatar ?? "",
    title: notice.title,
    excerpt: notice.kind === "status" ? (notice.statusName ?? "") : (notice.excerpt ?? ""),
    path: notice.path,
    skip: notice.skip,
    dedupe: notice.kind === "comment" ? 1 : 0,
  });
  const ids = rows.map((row) => row.user_id);
  for (const id of ids) await pruneUser.run({ user: id, keep: KEEP_PER_USER });
  const origin = emailOrigin(requestOrigin);
  if (!ids.length || !origin || !(await emailEnabled())) return;
  const body: NoticeBody = {
    kind: notice.kind,
    origin,
    title: notice.title,
    statusName: notice.statusName,
    actorName: notice.actorName,
    excerpt: notice.excerpt,
    path: notice.path,
  };
  await queueEmail.run({ post: postId, body: JSON.stringify(body), ids: JSON.stringify(ids) });
}

export async function queueStatusNotice(
  postId: number,
  status: string,
  actor: { id: number | null; name: string; avatar?: string | null },
  requestOrigin: string,
) {
  if (!(await notifyVotersEnabled())) return;
  const post = await findPost.get(postId);
  if (!post || post.category === "complete") return;
  await fanOut(
    postId,
    {
      kind: "status",
      title: post.title,
      statusName: await workflowName(status),
      actorName: actor.name,
      avatar: actor.avatar ?? "",
      path: `/post/${postId}`,
      skip: actor.id,
    },
    requestOrigin,
  );
}

export async function notifyStaffComment(options: {
  postId: number;
  commentId: number;
  html: string;
  title: string;
  authorId: number | null;
  authorName: string;
  authorAvatar?: string | null;
  origin: string;
}) {
  try {
    if (!(await notifyVotersEnabled())) return;
    await fanOut(
      options.postId,
      {
        kind: "comment",
        title: options.title,
        actorName: options.authorName,
        avatar: options.authorAvatar ?? "",
        excerpt: stripHtml(options.html).slice(0, 140),
        path: `/post/${options.postId}#comment-${options.commentId}`,
        skip: options.authorId,
      },
      options.origin,
    );
  } catch (error) {
    console.error("follower comment notice failed", error instanceof Error ? error.message : error);
  }
}

const recipient = db.query<{ email: string }>(
  "SELECT email FROM users WHERE id = ? AND email_updates = 1 AND suspended = 0 AND email <> ''",
);

export function isNoticeBody(body: string): boolean {
  try {
    const kind = (JSON.parse(body) as { kind?: unknown }).kind;
    return kind === "status" || kind === "comment";
  } catch {
    return false;
  }
}

export async function deliverNoticeEmail(userId: number, body: string) {
  const person = await recipient.get(userId);
  if (!person || !(await notifyVotersEnabled()) || !(await emailEnabled())) return;
  const notice = JSON.parse(body) as NoticeBody;
  const result = await sendNotice({
    kind: notice.kind,
    userId,
    item: {
      title: notice.title,
      url: `${notice.origin}${notice.path}`,
      note:
        notice.kind === "status"
          ? `Moved to ${notice.statusName ?? ""}`
          : `${notice.actorName ?? "The team"} replied`,
    },
    send: () => sendNoticeEmail(person.email, userId, notice),
  });
  if (result.outcome === "failed") {
    throw new Error(result.error || "Email provider did not accept the message");
  }
}

export function noticeSubject(notice: NoticeBody): string {
  const title = plainSubject(notice.title) || "a suggestion";
  if (notice.kind === "status") {
    return `${plainSubject(notice.statusName ?? "") || "Updated"}: ${title}`;
  }
  return `${plainSubject(notice.actorName ?? "") || "The team"} replied on “${title}”`;
}

export async function sendNoticeEmail(to: string, userId: number, notice: NoticeBody) {
  const url = safeHttpUrl(`${notice.origin}${notice.path}`);
  if (!url) return { sent: false, error: "Invalid link" };
  const unsubscribe = unsubscribeLinks(notice.origin, userId, "updates");
  const escape = escapeHtml;
  const title = escape(plainSubject(notice.title) || "a suggestion");
  const page =
    notice.kind === "status"
      ? {
          heading: `${escape(notice.statusName ?? "")}: ${title}`,
          intro: `A suggestion you follow moved to <strong>${escape(notice.statusName ?? "")}</strong>.`,
          label: "See the update",
        }
      : {
          heading: `${escape(notice.actorName ?? "The team")} replied`,
          intro: `The team commented on <strong>${title}</strong>, a suggestion you follow.`,
          body: notice.excerpt
            ? `<p style="font-size:14px;line-height:1.5;color:#18181b;margin:0 0 20px;padding:12px 14px;border-radius:12px;background:#f4f4f5">${escape(notice.excerpt)}</p>`
            : "",
          label: "Open comment",
        };
  return sendEmail({
    to,
    subject: noticeSubject(notice),
    html: emailPage({
      heading: page.heading,
      intro: page.intro,
      body: "body" in page ? page.body : undefined,
      action: { label: page.label, url },
      footer: preferencesFooter(`${notice.origin}/account`, unsubscribe),
    }),
    unsubscribe,
  });
}
