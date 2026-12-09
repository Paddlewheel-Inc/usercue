import { db } from "./db";

export interface Editor {
  id: number | null;
  name: string;
}

interface PostContent {
  title: string;
  body: string;
  author_id: number | null;
  author_name: string;
  created_at: number;
  edited_at: number | null;
  edited_by: number | null;
  edited_by_name: string;
}

interface CommentContent {
  post_id: number;
  body: string;
  author_id: number | null;
  author_name: string;
  created_at: number;
  edited_at: number | null;
  edited_by: number | null;
  edited_by_name: string;
}

interface VersionRow {
  id: number;
  title?: string;
  body: string;
  author_id: number | null;
  author_name: string;
  author_avatar: string | null;
  created_at: number;
}

const lockPost = db.query<PostContent>(
  `SELECT title, body, author_id, author_name, created_at, edited_at, edited_by, edited_by_name
   FROM posts WHERE id = ? FOR UPDATE`,
);
const insertPostRevision = db.query(
  `INSERT INTO post_revisions (post_id, title, body, author_id, author_name, created_at)
   VALUES (?, ?, ?, ?, ?, ?)`,
);
const markPostEdited = db.query(
  `UPDATE posts SET edited_at = EXTRACT(EPOCH FROM NOW())::BIGINT, edited_by = ?, edited_by_name = ?
   WHERE id = ?`,
);
const lockComment = db.query<CommentContent>(
  `SELECT post_id, body, author_id, author_name, created_at, edited_at, edited_by, edited_by_name
   FROM comments WHERE id = ? FOR UPDATE`,
);
const insertCommentRevision = db.query(
  `INSERT INTO comment_revisions (comment_id, body, author_id, author_name, created_at)
   VALUES (?, ?, ?, ?, ?)`,
);
const updateComment = db.query(
  `UPDATE comments SET body = ?, edited_at = EXTRACT(EPOCH FROM NOW())::BIGINT, edited_by = ?, edited_by_name = ?
   WHERE id = ?`,
);

const currentPost = db.query<VersionRow>(
  `SELECT 0 AS id, p.title, p.body,
     CASE WHEN p.edited_at IS NULL THEN p.author_id ELSE p.edited_by END AS author_id,
     CASE WHEN p.edited_at IS NULL THEN p.author_name ELSE p.edited_by_name END AS author_name,
     u.avatar_url AS author_avatar,
     COALESCE(p.edited_at, p.created_at) AS created_at
   FROM posts p
   LEFT JOIN users u ON u.id = CASE WHEN p.edited_at IS NULL THEN p.author_id ELSE p.edited_by END
   WHERE p.id = ?`,
);
const postRevisions = db.query<VersionRow>(
  `SELECT r.id, r.title, r.body, r.author_id, r.author_name, u.avatar_url AS author_avatar, r.created_at
   FROM post_revisions r
   LEFT JOIN users u ON u.id = r.author_id
   WHERE r.post_id = ?
   ORDER BY r.id DESC
   LIMIT 200`,
);
const currentComment = db.query<VersionRow>(
  `SELECT 0 AS id, c.body,
     CASE WHEN c.edited_at IS NULL THEN c.author_id ELSE c.edited_by END AS author_id,
     CASE WHEN c.edited_at IS NULL THEN c.author_name ELSE c.edited_by_name END AS author_name,
     u.avatar_url AS author_avatar,
     COALESCE(c.edited_at, c.created_at) AS created_at
   FROM comments c
   LEFT JOIN users u ON u.id = CASE WHEN c.edited_at IS NULL THEN c.author_id ELSE c.edited_by END
   WHERE c.id = ?`,
);
const commentRevisions = db.query<VersionRow>(
  `SELECT r.id, r.body, r.author_id, r.author_name, u.avatar_url AS author_avatar, r.created_at
   FROM comment_revisions r
   LEFT JOIN users u ON u.id = r.author_id
   WHERE r.comment_id = ?
   ORDER BY r.id DESC
   LIMIT 200`,
);
const commentBodies = db.query<{ body: string }>(
  "SELECT body FROM comment_revisions WHERE comment_id = ?",
);
const removePostRevision = db.query<{ title: string }>(
  "DELETE FROM post_revisions WHERE id = ? AND post_id = ? RETURNING title",
);
const removeCommentRevision = db.query<{ id: number }>(
  `DELETE FROM comment_revisions r USING comments c
   WHERE r.id = ? AND r.comment_id = ? AND c.id = r.comment_id AND c.post_id = ?
   RETURNING r.id`,
);

const versionAuthor = (row: { edited_at: number | null } & Omit<PostContent, "title" | "body">) =>
  row.edited_at === null
    ? { id: row.author_id, name: row.author_name, at: row.created_at }
    : { id: row.edited_by, name: row.edited_by_name || row.author_name, at: row.edited_at };

export async function recordPostEdit(
  postId: number,
  next: { title?: string; body?: string },
  editor: Editor,
): Promise<PostContent | null> {
  const before = await lockPost.get(postId);
  if (!before) return null;
  const titleChanged = next.title !== undefined && next.title !== before.title;
  const bodyChanged = next.body !== undefined && next.body !== before.body;
  if (!titleChanged && !bodyChanged) return null;
  const wrote = versionAuthor(before);
  await insertPostRevision.run(postId, before.title, before.body, wrote.id, wrote.name, wrote.at);
  await markPostEdited.run(editor.id, editor.name, postId);
  return before;
}

export async function editComment(
  commentId: number,
  body: string,
  editor: Editor,
): Promise<{ before: CommentContent; earlier: string[] } | null> {
  return db.transaction(async () => {
    const before = await lockComment.get(commentId);
    if (!before || before.body === body) return null;
    const earlier = [before.body, ...(await commentBodies.all(commentId)).map((row) => row.body)];
    const wrote = versionAuthor(before);
    await insertCommentRevision.run(commentId, before.body, wrote.id, wrote.name, wrote.at);
    await updateComment.run(body, editor.id, editor.name, commentId);
    return { before, earlier };
  });
}

const serializeVersion = (row: VersionRow, current: boolean) => ({
  id: current ? null : row.id,
  current,
  body: row.body,
  authorId: row.author_id,
  authorName: row.author_name,
  authorAvatar: row.author_avatar || null,
  createdAt: row.created_at,
});

export async function postVersions(postId: number) {
  const current = await currentPost.get(postId);
  if (!current) return null;
  const older = await postRevisions.all(postId);
  return [current, ...older].map((row, index) => ({
    ...serializeVersion(row, index === 0),
    title: row.title ?? "",
  }));
}

export async function commentVersions(commentId: number) {
  const current = await currentComment.get(commentId);
  if (!current) return null;
  const older = await commentRevisions.all(commentId);
  return [serializeVersion(current, true), ...older.map((row) => serializeVersion(row, false))];
}

export async function deletePostRevision(postId: number, revisionId: number) {
  return (await removePostRevision.get(revisionId, postId)) !== undefined;
}

export async function deleteCommentRevision(postId: number, commentId: number, revisionId: number) {
  return (await removeCommentRevision.get(revisionId, commentId, postId)) !== undefined;
}
