import { db } from "./db";
import { postVisibleSql, type Viewer, viewerParams } from "./visibility";
import type { WorkspaceRow } from "./workspace";

const VISIBLE = postVisibleSql("p", "b");

interface Counts {
  posts: number;
  votes_cast: number;
  votes_received: number;
  comments: number;
  shipped: number;
}

const countsQuery = db.query<Counts>(
  `SELECT
     (SELECT COUNT(*)::int FROM posts p
       WHERE p.author_id = $user AND p.created_at >= $start AND p.created_at < $end) AS posts,
     (SELECT COUNT(*)::int FROM votes v
       WHERE v.user_id = $user AND v.created_at >= $start AND v.created_at < $end) AS votes_cast,
     (SELECT COUNT(*)::int FROM votes v JOIN posts p ON p.id = v.post_id
       WHERE v.voter_id NOT LIKE 'import:%' AND p.author_id = $user AND v.user_id IS DISTINCT FROM $user
         AND v.created_at >= $start AND v.created_at < $end) AS votes_received,
     (SELECT COUNT(*)::int FROM comments c
       WHERE c.author_id = $user AND c.created_at >= $start AND c.created_at < $end) AS comments,
     (SELECT COUNT(DISTINCT p.id)::int FROM status_changes sc
       JOIN posts p ON p.id = sc.post_id
       JOIN workflow_statuses ws ON ws.id = sc.status
       WHERE p.author_id = $user AND ws.category = 'complete'
         AND sc.created_at >= $start AND sc.created_at < $end) AS shipped`,
);

const shippedQuery = db.query<{ id: number; title: string; at: number }>(
  `SELECT p.id, p.title, MAX(sc.created_at)::bigint AS at FROM status_changes sc
   JOIN posts p ON p.id = sc.post_id
   JOIN boards b ON b.id = p.board_id
   JOIN workflow_statuses ws ON ws.id = sc.status
   WHERE p.author_id = $user AND ws.category = 'complete'
     AND sc.created_at >= $start AND sc.created_at < $end AND ${VISIBLE}
   GROUP BY p.id, p.title ORDER BY at DESC LIMIT 5`,
);

const topPostQuery = db.query<{ id: number; title: string; votes: number; status: string }>(
  `SELECT p.id, p.title, p.vote_count AS votes, p.status FROM posts p
   JOIN boards b ON b.id = p.board_id
   WHERE p.author_id = $user AND p.created_at >= $start AND p.created_at < $end AND ${VISIBLE}
   ORDER BY p.vote_count DESC, p.created_at LIMIT 1`,
);

const topBoardQuery = db.query<{ name: string; posts: number }>(
  `SELECT b.name, COUNT(*)::int AS posts FROM posts p JOIN boards b ON b.id = p.board_id
   WHERE p.author_id = $user AND p.created_at >= $start AND p.created_at < $end AND ${VISIBLE}
   GROUP BY b.id, b.name ORDER BY posts DESC, b.name LIMIT 1`,
);

const busiestMonthQuery = db.query<{ month: number; actions: number }>(
  `SELECT EXTRACT(MONTH FROM to_timestamp(at) AT TIME ZONE 'UTC')::int AS month,
          COUNT(*)::int AS actions
   FROM (
     SELECT created_at AS at FROM posts WHERE author_id = $user
     UNION ALL SELECT created_at FROM comments WHERE author_id = $user
     UNION ALL SELECT created_at FROM votes WHERE user_id = $user
   ) activity
   WHERE at >= $start AND at < $end
   GROUP BY month ORDER BY actions DESC, month LIMIT 1`,
);

const communityQuery = db.query<{ posts: number; shipped: number; people: number }>(
  `SELECT
     (SELECT COUNT(*)::int FROM posts p JOIN boards b ON b.id = p.board_id
       WHERE p.created_at >= $start AND p.created_at < $end AND ${VISIBLE}) AS posts,
     (SELECT COUNT(DISTINCT p.id)::int FROM status_changes sc
       JOIN posts p ON p.id = sc.post_id JOIN boards b ON b.id = p.board_id
       JOIN workflow_statuses ws ON ws.id = sc.status
       WHERE ws.category = 'complete' AND sc.created_at >= $start AND sc.created_at < $end
         AND ${VISIBLE}) AS shipped,
     (SELECT COUNT(DISTINCT author_id)::int FROM (
       SELECT author_id FROM posts WHERE created_at >= $start AND created_at < $end
       UNION SELECT author_id FROM comments WHERE created_at >= $start AND created_at < $end
     ) people WHERE author_id IS NOT NULL) AS people`,
);

const activeYearsQuery = db.query<{ year: number }>(
  `SELECT DISTINCT EXTRACT(YEAR FROM to_timestamp(at) AT TIME ZONE 'UTC')::int AS year FROM (
     SELECT created_at AS at FROM posts WHERE author_id = $user AND created_at >= $start AND created_at < $cutoff
     UNION ALL SELECT created_at FROM comments WHERE author_id = $user AND created_at >= $start AND created_at < $cutoff
     UNION ALL SELECT created_at FROM votes WHERE user_id = $user AND created_at >= $start AND created_at < $cutoff
   ) activity
   ORDER BY year DESC`,
);
const lastActiveQuery = db.query<{ last: number | null }>(
  `SELECT MAX(at)::bigint AS last FROM (
     SELECT MAX(created_at) AS at FROM posts WHERE author_id = $user AND created_at >= $start AND created_at < $cutoff
     UNION ALL SELECT MAX(created_at) FROM comments WHERE author_id = $user AND created_at >= $start AND created_at < $cutoff
     UNION ALL SELECT MAX(created_at) FROM votes WHERE user_id = $user AND created_at >= $start AND created_at < $cutoff
   ) activity`,
);
const activeBeforeQuery = db.query<{ active: boolean }>(
  `SELECT EXISTS (SELECT 1 FROM posts WHERE author_id = $user AND created_at >= $start AND created_at < $cutoff)
     OR EXISTS (SELECT 1 FROM comments WHERE author_id = $user AND created_at >= $start AND created_at < $cutoff)
     OR EXISTS (SELECT 1 FROM votes WHERE user_id = $user AND created_at >= $start AND created_at < $cutoff)
     AS active`,
);

const readEnabled = db.query<{ recap_enabled: number }>(
  "SELECT recap_enabled FROM workspace WHERE id = 1",
);
const writeEnabled = db.query("UPDATE workspace SET recap_enabled = ? WHERE id = 1");

export async function recapEnabled(
  workspace?: Pick<WorkspaceRow, "recap_enabled">,
): Promise<boolean> {
  return ((workspace ?? (await readEnabled.get()))?.recap_enabled ?? 1) === 1;
}

export async function setRecapEnabled(enabled: boolean) {
  await writeEnabled.run(enabled ? 1 : 0);
}

export function yearRange(year: number) {
  return { start: Date.UTC(year, 0, 1) / 1000, end: Date.UTC(year + 1, 0, 1) / 1000 };
}

export function openRecapYear(now = new Date()): number | null {
  return now.getUTCMonth() >= 10 ? now.getUTCFullYear() : null;
}

export async function hasRecap(userId: number, year: number): Promise<boolean> {
  const params = {
    user: userId,
    start: Date.UTC(year, 0, 1) / 1000,
    cutoff: Date.UTC(year, 10, 1) / 1000,
  };
  return (await activeBeforeQuery.get(params))?.active === true;
}

const earlierYears = (userId: number, now: Date) => {
  const current = now.getUTCFullYear();
  return {
    user: userId,
    start: Date.UTC(current - 9, 0, 1) / 1000,
    cutoff: Date.UTC(current, 0, 1) / 1000,
  };
};

export async function pastRecapYear(userId: number, now = new Date()): Promise<number | null> {
  const last = (await lastActiveQuery.get(earlierYears(userId, now)))?.last;
  return last ? new Date(Number(last) * 1000).getUTCFullYear() : null;
}

export async function recapYears(userId: number, now = new Date()): Promise<number[]> {
  const open = openRecapYear(now);
  const years = open !== null && (await hasRecap(userId, open)) ? [open] : [];
  for (const row of await activeYearsQuery.all(earlierYears(userId, now))) years.push(row.year);
  return years;
}

export async function buildRecap(viewer: Viewer & { id: number }, year: number) {
  const params = { user: viewer.id, ...yearRange(year), ...viewerParams(viewer) };
  const [counts, shipped, topPost, topBoard, busiest, community] = await Promise.all([
    countsQuery.get(params),
    shippedQuery.all(params),
    topPostQuery.get(params),
    topBoardQuery.get(params),
    busiestMonthQuery.get(params),
    communityQuery.get(params),
  ]);
  return {
    year,
    posts: counts?.posts ?? 0,
    votesCast: counts?.votes_cast ?? 0,
    votesReceived: counts?.votes_received ?? 0,
    comments: counts?.comments ?? 0,
    shipped: counts?.shipped ?? 0,
    shippedPosts: shipped.map((row) => ({ id: row.id, title: row.title })),
    topPost: topPost ?? null,
    topBoard: topBoard ?? null,
    busiestMonth: busiest?.month ?? null,
    community: {
      posts: community?.posts ?? 0,
      shipped: community?.shipped ?? 0,
      people: community?.people ?? 0,
    },
  };
}
