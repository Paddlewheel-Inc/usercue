import { stripHtml } from "@usercue/shared";
import { db } from "./db";
import {
  hasPermission,
  parsePermissions,
  readRoles,
  userPermissionsSql,
  userRolesSql,
} from "./roles";
import { clip, publicName } from "./text";
import { postIdVisibleSql, postVisibleSql, type Viewer, viewerParams } from "./visibility";

const LIST_LIMIT = 20;

interface ProfileRow {
  id: number;
  name: string;
  avatar_url: string | null;
  bio: string;
  suspended: number;
  profile_hidden: number;
  created_at: number;
  roles: unknown;
  permissions: string | null;
}

interface StatsRow {
  posts: number;
  comments: number;
  votes: number;
}

interface PostRow {
  id: number;
  title: string;
  status: string;
  vote_count: number;
  comment_count: number;
  created_at: number;
  board: string;
  board_name: string;
}

interface CommentRow {
  id: number;
  post_id: number;
  post_title: string;
  body: string;
  created_at: number;
}

const findProfile = db.query<ProfileRow>(
  `SELECT u.id, u.name, u.avatar_url, u.bio, u.suspended, u.profile_hidden, u.created_at,
          ${userRolesSql("u.id")} AS roles, ${userPermissionsSql("u.id")} AS permissions
   FROM users u
   WHERE u.id = ?`,
);
const profileStats = db.query<StatsRow>(
  `SELECT
     (SELECT COUNT(*)::int FROM posts p JOIN boards b ON b.id = p.board_id
       WHERE p.author_id = $id AND ${postVisibleSql("p", "b")}) AS posts,
     (SELECT COUNT(*)::int FROM comments c
       WHERE c.author_id = $id AND ${postIdVisibleSql("c.post_id")}) AS comments,
     (SELECT COALESCE(SUM(p.vote_count), 0)::int FROM posts p JOIN boards b ON b.id = p.board_id
       WHERE p.author_id = $id AND ${postVisibleSql("p", "b")}) AS votes`,
);
const profilePosts = db.query<PostRow>(
  `SELECT p.id, p.title, p.status, p.vote_count, p.comment_count, p.created_at,
          b.slug AS board, b.name AS board_name
   FROM posts p
   JOIN boards b ON b.id = p.board_id
   WHERE p.author_id = $id AND p.archived_at IS NULL AND ${postVisibleSql("p", "b")}
   ORDER BY p.created_at DESC, p.id DESC
   LIMIT ${LIST_LIMIT}`,
);
const profileComments = db.query<CommentRow>(
  `SELECT c.id, c.post_id, p.title AS post_title, c.body, c.created_at
   FROM comments c
   JOIN posts p ON p.id = c.post_id
   JOIN boards b ON b.id = p.board_id
   WHERE c.author_id = $id AND ${postVisibleSql("p", "b")}
   ORDER BY c.created_at DESC, c.id DESC
   LIMIT ${LIST_LIMIT}`,
);
const readHidden = db.query<{ profile_hidden: number }>(
  "SELECT profile_hidden FROM users WHERE id = ?",
);
const findStaffEntry = db.query<{ title: string; bio: string }>(
  "SELECT title, bio FROM staff_page_entries WHERE user_id = ?",
);
const readBio = db.query<{ bio: string }>("SELECT bio FROM users WHERE id = ?");
const writeHidden = db.query("UPDATE users SET profile_hidden = ? WHERE id = ?");

export async function loadProfile(id: number, viewer: Viewer) {
  const row = await findProfile.get(id);
  if (!row) return null;
  const name = publicName(row.name);
  if (row.profile_hidden === 1 || row.suspended === 1) {
    return { id: row.id, name, hidden: true as const };
  }
  const staff = hasPermission(parsePermissions(row.permissions), "dashboard");
  const entry = staff ? await findStaffEntry.get(row.id) : null;
  const [stats, posts, comments] = await Promise.all([
    profileStats.get({ id: row.id, ...viewerParams(viewer) }),
    profilePosts.all({ id: row.id, ...viewerParams(viewer) }),
    profileComments.all({ id: row.id, ...viewerParams(viewer) }),
  ]);
  return {
    id: row.id,
    name,
    hidden: false as const,
    avatarUrl: row.avatar_url || null,
    bio: row.bio,
    staffBio: entry?.bio ?? "",
    title: entry?.title ?? "",
    roles: staff ? readRoles(row.roles) : [],
    joinedAt: Number(row.created_at),
    stats: {
      posts: stats?.posts ?? 0,
      comments: stats?.comments ?? 0,
      votesReceived: stats?.votes ?? 0,
    },
    posts: posts.map((post) => ({
      id: post.id,
      title: post.title,
      status: post.status,
      voteCount: post.vote_count,
      commentCount: post.comment_count,
      createdAt: Number(post.created_at),
      board: post.board,
      boardName: post.board_name,
    })),
    comments: comments.map((comment) => ({
      id: comment.id,
      postId: comment.post_id,
      postTitle: comment.post_title,
      excerpt: clip(stripHtml(comment.body), 200),
      createdAt: Number(comment.created_at),
    })),
  };
}

export async function profileVisible(userId: number): Promise<boolean> {
  return (await readHidden.get(userId))?.profile_hidden !== 1;
}

export async function setProfileVisible(userId: number, visible: boolean): Promise<void> {
  await writeHidden.run(visible ? 0 : 1, userId);
}

export async function profileBio(userId: number): Promise<string> {
  return (await readBio.get(userId))?.bio ?? "";
}
