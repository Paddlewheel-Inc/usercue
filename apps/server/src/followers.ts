import { stripHtml } from "@usercue/shared";
import { db } from "./db";
import { renderEmail, withWatermark } from "./emailTemplates";
import { pruneInboxes } from "./inbox";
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
import { notifyVotersEnabled, workspaceBranding } from "./workspace";

export type FollowSource = "author" | "vote" | "comment" | "manual";

export const followAudienceSql = (post: string) => `u.suspended = 0 AND u.kind = 'person' AND (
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

const addBoardFollow = db.query(
  "INSERT INTO board_followers (board_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
);
const removeBoardFollow = db.query(
  "DELETE FROM board_followers WHERE board_id = ? AND user_id = ?",
);
const insertBoardNotices = db.query<{ user_id: number }>(
  `INSERT INTO notifications (user_id, kind, actor_id, actor_name, actor_avatar, title, excerpt, path)
   SELECT u.id, 'post', p.author_id, p.author_name, COALESCE(a.avatar_url, ''), p.title, b.name,
          '/post/' || p.id
   FROM posts p
   JOIN boards b ON b.id = p.board_id
   JOIN board_followers f ON f.board_id = b.id
   JOIN users u ON u.id = f.user_id
   LEFT JOIN users a ON a.id = p.author_id
   WHERE p.id = $post::int AND u.suspended = 0 AND u.kind = 'person'
     AND u.id IS DISTINCT FROM $skip::int
     AND ${userSeesPostSql("p.id", "u.id")}
   RETURNING user_id`,
);

export async function followBoard(boardId: number, userId: number, following: boolean) {
  await (following ? addBoardFollow : removeBoardFollow).run(boardId, userId);
}

export async function notifyBoardFollowers(postId: number, authorId: number | null) {
  try {
    const rows = await insertBoardNotices.all({ post: postId, skip: authorId });
    await pruneInboxes(rows.map((row) => row.user_id));
  } catch (error) {
    console.error("board follower notice failed", error instanceof Error ? error.message : error);
  }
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
  `INSERT INTO notifications (user_id, kind, actor_id, actor_name, actor_avatar, title, excerpt, path)
   SELECT u.id, $kind, $skip::int, $actor, $avatar, $title, $excerpt, $path FROM users u
   WHERE ${followAudienceSql("$post::int")}
     AND ($skip::int IS NULL OR u.id <> $skip::int)
     AND ($dedupe::int = 0
       OR NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id AND n.path = $path))
   RETURNING user_id`,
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
  await pruneInboxes(ids);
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
  path = `/post/${postId}`,
): Promise<boolean> {
  if (!(await notifyVotersEnabled())) return false;
  const post = await findPost.get(postId);
  if (!post || post.category === "complete") return false;
  await fanOut(
    postId,
    {
      kind: "status",
      title: post.title,
      statusName: await workflowName(status),
      actorName: actor.name,
      avatar: actor.avatar ?? "",
      path,
      skip: actor.id,
    },
    requestOrigin,
  );
  return true;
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

export async function renderNotice(notice: NoticeBody) {
  const post = plainSubject(notice.title) || "a suggestion";
  const site = (await workspaceBranding()).name;
  return notice.kind === "status"
    ? renderEmail("status", {
        site,
        post,
        status: plainSubject(notice.statusName ?? "") || "Updated",
        actor: plainSubject(notice.actorName ?? "") || "The team",
      })
    : renderEmail("comment", {
        site,
        post,
        actor: plainSubject(notice.actorName ?? "") || "The team",
      });
}

export async function sendNoticeEmail(to: string, userId: number, notice: NoticeBody) {
  const url = safeHttpUrl(`${notice.origin}${notice.path}`);
  if (!url) return { sent: false, error: "Invalid link" };
  const unsubscribe = unsubscribeLinks(notice.origin, userId, "updates");
  const email = await renderNotice(notice);
  const body =
    notice.kind !== "status" && notice.excerpt
      ? `<p style="font-size:14px;line-height:1.5;color:#18181b;margin:0 0 20px;padding:12px 14px;border-radius:12px;background:#f4f4f5">${escapeHtml(notice.excerpt)}</p>`
      : undefined;
  return sendEmail({
    to,
    subject: email.subject,
    senderName: email.senderName,
    html: emailPage({
      heading: email.heading,
      intro: email.message,
      body,
      action: { label: email.button, url },
      footer: withWatermark(
        preferencesFooter(`${notice.origin}/account`, unsubscribe),
        email.watermark,
      ),
    }),
    unsubscribe,
  });
}
