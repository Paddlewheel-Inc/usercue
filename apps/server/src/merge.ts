import { db } from "./db";
import { mergeAnswers } from "./mergeAnswers";

const copyVotes = db.query(
  `INSERT INTO votes (post_id, voter_id, user_id, created_at)
   SELECT $target::int, voter_id, user_id, created_at FROM votes v
   WHERE v.post_id = $source
     AND NOT EXISTS (SELECT 1 FROM votes o WHERE o.post_id = $target::int AND o.user_id = v.user_id)
   ON CONFLICT (post_id, voter_id) DO NOTHING`,
);
const copyTags = db.query(
  `INSERT INTO post_tags (post_id, tag_id)
   SELECT ?::int, tag_id FROM post_tags WHERE post_id = ?
   ON CONFLICT DO NOTHING`,
);
const addTag = db.query(
  "INSERT INTO post_tags (post_id, tag_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
);
const copyFollowers = db.query(
  `INSERT INTO post_followers (post_id, user_id, following, source, created_at)
   SELECT ?::int, user_id, following, source, created_at FROM post_followers WHERE post_id = ?
   ON CONFLICT (post_id, user_id) DO NOTHING`,
);
const copyAutoReplies = db.query(
  `INSERT INTO auto_reply_posts (reply_id, post_id, comment_id, created_at)
   SELECT reply_id, ?::int, comment_id, created_at FROM auto_reply_posts WHERE post_id = ?
   ON CONFLICT DO NOTHING`,
);
const sharedReplies = `
  FROM auto_reply_posts s
  JOIN auto_reply_posts t ON t.reply_id = s.reply_id AND t.post_id = $target::int
  WHERE s.post_id = $source::int AND s.comment_id IS NOT NULL AND t.comment_id IS NOT NULL`;
const reparentDuplicateReplies = db.query(
  `UPDATE comments c SET parent_id = d.keep
   FROM (SELECT s.comment_id AS drop, t.comment_id AS keep ${sharedReplies}) d
   WHERE c.parent_id = d.drop`,
);
const deleteDuplicateReplies = db.query(
  `DELETE FROM comments c WHERE c.id IN (SELECT s.comment_id ${sharedReplies})`,
);
const adoptReplyComments = db.query(
  `UPDATE auto_reply_posts t SET comment_id = s.comment_id
   FROM auto_reply_posts s
   WHERE s.post_id = $source::int AND t.post_id = $target::int AND s.reply_id = t.reply_id
     AND t.comment_id IS NULL AND s.comment_id IS NOT NULL`,
);
const lockPosts = db.query<{ id: number }>(
  "SELECT id FROM posts WHERE id IN (?, ?) ORDER BY id FOR UPDATE",
);
const copyTasks = db.query(
  `INSERT INTO task_posts (task_id, post_id, created_at)
   SELECT task_id, ?::int, created_at FROM task_posts WHERE post_id = ?
   ON CONFLICT DO NOTHING`,
);
const moveComments = db.query("UPDATE comments SET post_id = ? WHERE post_id = ?");
const moveNotes = db.query("UPDATE post_notes SET post_id = ? WHERE post_id = ?");
const moveEntries = db.query(
  `INSERT INTO changelog_posts (entry_id, post_id, position)
   SELECT entry_id, ?::int, position FROM changelog_posts WHERE post_id = ?
   ON CONFLICT DO NOTHING`,
);
const moveRedirects = db.query("UPDATE post_redirects SET to_id = ? WHERE to_id = ?");
const addRedirect = db.query(
  `INSERT INTO post_redirects (from_id, to_id) VALUES (?, ?)
   ON CONFLICT (from_id) DO UPDATE SET to_id = EXCLUDED.to_id`,
);
const moveCommentReports = db.query(
  "UPDATE reports SET post_id = ? WHERE post_id = ? AND comment_id IS NOT NULL",
);
const moveIssueLinks = db.query(
  `UPDATE post_issue_links s SET post_id = $target::int
   WHERE s.post_id = $source::int AND NOT EXISTS (
     SELECT 1 FROM post_issue_links t
     WHERE t.post_id = $target::int AND t.provider = s.provider AND t.key = s.key)`,
);
const moveGithubLinks = db.query(
  `UPDATE post_github_links s SET post_id = $target::int
   WHERE s.post_id = $source::int AND NOT EXISTS (
     SELECT 1 FROM post_github_links t
     WHERE t.post_id = $target::int AND t.kind = s.kind AND t.owner = s.owner
       AND t.repo = s.repo AND t.ref = s.ref)`,
);
const moveCard = db.query(
  `UPDATE pm_links SET post_id = $target::int
   WHERE post_id = $source::int AND NOT EXISTS (SELECT 1 FROM pm_links WHERE post_id = $target::int)`,
);
const movePreviews = db.query(
  `UPDATE post_previews s SET post_id = $target::int
   WHERE s.post_id = $source::int AND NOT EXISTS (
     SELECT 1 FROM post_previews t WHERE t.post_id = $target::int AND t.url = s.url)`,
);
const removePost = db.query("DELETE FROM posts WHERE id = ?");
const recount = db.query(
  `UPDATE posts
   SET vote_count = (SELECT COUNT(*)::int FROM votes WHERE post_id = $id),
       comment_count = (SELECT COUNT(*)::int FROM comments WHERE post_id = $id)
   WHERE id = $id`,
);
const dropSourcePin = db.query(
  `UPDATE comments SET pinned_at = NULL
   WHERE post_id = $source
     AND EXISTS (SELECT 1 FROM comments WHERE post_id = $target AND pinned_at IS NOT NULL)`,
);
const findRedirect = db.query<{ to_id: number }>(
  "SELECT to_id FROM post_redirects WHERE from_id = ?",
);

export function mergePosts(
  sourceId: number,
  targetId: number,
  approved: string[] = [],
  tagIds?: number[],
) {
  return db.transaction(async () => {
    if ((await lockPosts.all(sourceId, targetId)).length !== 2) return false;
    const conflicts = await mergeAnswers(sourceId, targetId, approved);
    if (conflicts) return conflicts;
    await copyTasks.run(targetId, sourceId);
    await copyVotes.run({ source: sourceId, target: targetId });
    if (tagIds) for (const tagId of tagIds) await addTag.run(targetId, tagId);
    else await copyTags.run(targetId, sourceId);
    await copyFollowers.run(targetId, sourceId);
    await reparentDuplicateReplies.run({ source: sourceId, target: targetId });
    await deleteDuplicateReplies.run({ source: sourceId, target: targetId });
    await adoptReplyComments.run({ source: sourceId, target: targetId });
    await copyAutoReplies.run(targetId, sourceId);
    await dropSourcePin.run({ source: sourceId, target: targetId });
    await moveComments.run(targetId, sourceId);
    await moveNotes.run(targetId, sourceId);
    await moveEntries.run(targetId, sourceId);
    await moveRedirects.run(targetId, sourceId);
    await addRedirect.run(sourceId, targetId);
    await moveCommentReports.run(targetId, sourceId);
    await moveIssueLinks.run({ source: sourceId, target: targetId });
    await moveGithubLinks.run({ source: sourceId, target: targetId });
    await moveCard.run({ source: sourceId, target: targetId });
    await movePreviews.run({ source: sourceId, target: targetId });
    await removePost.run(sourceId);
    await recount.run({ id: targetId });
    return true;
  });
}

export async function redirectTarget(postId: number): Promise<number | null> {
  return (await findRedirect.get(postId))?.to_id ?? null;
}
