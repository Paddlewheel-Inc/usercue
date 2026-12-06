import { db } from "./db";
import { voteLimit } from "./workspace";

const sameVoter = "(voter_id = $voter OR ($user::int IS NOT NULL AND user_id = $user::int))";

export const votedSql = (postId: string) =>
  `EXISTS (SELECT 1 FROM votes WHERE post_id = ${postId} AND ${sameVoter})`;

const lockPost = db.query("SELECT id FROM posts WHERE id = ? FOR UPDATE");
// NO KEY so it does not block foreign key checks, which a status edit makes after locking its post
const lockUser = db.query("SELECT id FROM users WHERE id = ? FOR NO KEY UPDATE");
const insertVote = db.query(
  "INSERT INTO votes (post_id, voter_id, user_id) VALUES (?, ?, ?) ON CONFLICT (post_id, voter_id) DO NOTHING",
);
const deleteVotes = db.query<{ post_id: number }>(
  `DELETE FROM votes WHERE post_id = $post AND ${sameVoter} RETURNING post_id`,
);
const findVote = db.query<{ voted: boolean }>(`SELECT ${votedSql("$post")} AS voted`);
const bumpVotes = db.query("UPDATE posts SET vote_count = vote_count + ? WHERE id = ?");
const readVotes = db.query<{ vote_count: number }>("SELECT vote_count FROM posts WHERE id = ?");
const claimGuestVotes = db.query(
  `UPDATE votes v SET user_id = $user
   WHERE v.voter_id = $voter AND v.user_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM votes o WHERE o.post_id = v.post_id AND o.user_id = $user)`,
);

const countActiveVotes = db.query<{ n: number }>(
  `SELECT COUNT(DISTINCT v.post_id)::int AS n
   FROM votes v
   JOIN posts p ON p.id = v.post_id
   JOIN workflow_statuses s ON s.id = p.status
   WHERE s.category IN ('open', 'planned', 'in_progress')
     AND (v.voter_id = $voter OR ($user::int IS NOT NULL AND v.user_id = $user::int))`,
);

export async function voteBudget(voterId: string, userId: number | null) {
  const limit = await voteLimit();
  if (limit === 0) return { limit, used: 0 };
  const row = await countActiveVotes.get({ voter: voterId, user: userId });
  return { limit, used: row?.n ?? 0 };
}

export async function hasVotesLeft(voterId: string, userId: number | null) {
  const { limit, used } = await voteBudget(voterId, userId);
  return limit === 0 || used < limit;
}

export async function hasVoted(postId: number, voterId: string, userId: number | null) {
  return Boolean((await findVote.get({ post: postId, voter: voterId, user: userId }))?.voted);
}

export function toggleVote(postId: number, voterId: string, userId: number | null) {
  return db.transaction(async () => {
    // two devices on one account can vote, or sign in, at the same moment
    if (userId !== null) await lockUser.get(userId);
    await lockPost.get(postId);
    const removed = await deleteVotes.all({ post: postId, voter: voterId, user: userId });
    if (removed.length) await bumpVotes.run(-removed.length, postId);
    else {
      await insertVote.run(postId, voterId, userId);
      await bumpVotes.run(1, postId);
    }
    return { voteCount: (await readVotes.get(postId))?.vote_count ?? 0 };
  });
}

export function claimVotes(voterId: string, userId: number) {
  return db.transaction(async () => {
    // without this, two devices signing in at once could each claim a vote on the same post
    await lockUser.get(userId);
    await claimGuestVotes.run({ voter: voterId, user: userId });
  });
}
