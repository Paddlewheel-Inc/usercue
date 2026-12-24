import { isEmptyHtml, stripHtml } from "@usercue/shared";
import { db } from "./db";
import { notifyStaffComment } from "./followers";
import { notifyComment } from "./notify";
import { hasPermission, parsePermissions, userPermissionsSql } from "./roles";
import { emitWebhook } from "./webhooks";

interface PendingReply {
  id: number;
  body: string;
  author_id: number | null;
  author_name: string;
  author_avatar: string | null;
  permissions: string | null;
}

const pendingReplies = db.query<PendingReply>(
  `SELECT r.id, r.body, r.author_id, COALESCE(u.name, r.persona_name) AS author_name,
          COALESCE(u.avatar_url, r.persona_avatar) AS author_avatar,
          ${userPermissionsSql("u.id")} AS permissions
   FROM auto_replies r
   JOIN post_tags pt ON pt.tag_id = r.tag_id AND pt.post_id = $post
   LEFT JOIN users u ON u.id = r.author_id
   WHERE r.enabled = 1 AND COALESCE(u.suspended, 0) = 0
     AND ($imported::int = 0 OR r.include_imported = 1)
     AND NOT EXISTS (SELECT 1 FROM auto_reply_posts ap WHERE ap.reply_id = r.id AND ap.post_id = $post)
   ORDER BY r.id`,
);
const claimReply = db.query<{ reply_id: number }>(
  `INSERT INTO auto_reply_posts (reply_id, post_id) VALUES (?, ?)
   ON CONFLICT DO NOTHING RETURNING reply_id`,
);
const insertComment = db.query<{ id: number }>(
  `INSERT INTO comments (post_id, parent_id, author_name, body, is_team, author_id, author_avatar)
   VALUES (?, NULL, ?, ?, 1, ?, ?) RETURNING id`,
);
const linkComment = db.query(
  "UPDATE auto_reply_posts SET comment_id = ? WHERE reply_id = ? AND post_id = ?",
);
const bumpComments = db.query("UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?");
const findPost = db.query<{
  title: string;
  body: string;
  author_name: string;
  author_avatar: string | null;
  status: string;
  board_name: string;
  vote_count: number;
}>(
  `SELECT p.title, p.body, p.author_name, p.status, p.vote_count, b.name AS board_name,
          COALESCE(u.avatar_url, '') AS author_avatar
   FROM posts p JOIN boards b ON b.id = p.board_id LEFT JOIN users u ON u.id = p.author_id
   WHERE p.id = ?`,
);

function postReply(postId: number, reply: PendingReply) {
  return db.transaction(async () => {
    if (!(await claimReply.get(reply.id, postId))) return null;
    const comment = await insertComment.get(
      postId,
      reply.author_name,
      reply.body,
      reply.author_id,
      reply.author_id === null ? (reply.author_avatar ?? "") : "",
    );
    if (!comment) return null;
    await linkComment.run(comment.id, reply.id, postId);
    await bumpComments.run(postId);
    return comment.id;
  });
}

export async function runAutoReplies(
  postId: number,
  origin: string,
  options: { imported?: boolean } = {},
): Promise<number[]> {
  const posted: number[] = [];
  try {
    const pending = await pendingReplies.all({ post: postId, imported: options.imported ? 1 : 0 });
    for (const reply of pending) {
      if (
        reply.author_id !== null &&
        !hasPermission(parsePermissions(reply.permissions), "dashboard")
      ) {
        continue;
      }
      if (isEmptyHtml(reply.body)) continue;
      const commentId = await postReply(postId, reply);
      if (!commentId) continue;
      posted.push(commentId);
      const post = await findPost.get(postId);
      if (!post) continue;
      void notifyComment(
        origin,
        {
          id: postId,
          title: post.title,
          body: post.body,
          authorName: post.author_name,
          authorAvatar: post.author_avatar || null,
          boardName: post.board_name,
          status: post.status,
          voteCount: post.vote_count,
        },
        { authorName: reply.author_name },
      );
      void emitWebhook("comment.created", {
        id: commentId,
        postId,
        postTitle: post.title,
        authorName: reply.author_name,
        isTeam: true,
        body: stripHtml(reply.body),
        url: `${origin}/post/${postId}#comment-${commentId}`,
      });
      await notifyStaffComment({
        postId,
        commentId,
        html: reply.body,
        title: post.title,
        authorId: reply.author_id,
        authorName: reply.author_name,
        authorAvatar: reply.author_avatar,
        origin,
      });
    }
  } catch (error) {
    console.error("auto-reply failed", error instanceof Error ? error.message : error);
  }
  return posted;
}
