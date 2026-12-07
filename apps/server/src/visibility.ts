import {
  BOARD_VISIBILITIES,
  type BoardVisibility,
  POST_VISIBILITIES,
  type PostVisibility,
} from "@usercue/shared";
import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { db } from "./db";
import type { AppEnv } from "./middleware";

export interface Viewer {
  id: number | null;
  staff: boolean;
}

export const GUEST: Viewer = { id: null, staff: false };

export function viewerOf(c: Context<AppEnv>): Viewer {
  const user = c.get("user");
  if (!user || user.suspended) return GUEST;
  return { id: user.id, staff: user.staff };
}

export function viewerParams(viewer: Viewer) {
  return { viewerId: viewer.id, viewerStaff: viewer.staff ? 1 : 0 };
}

const VIEWER_ID = "$viewerId::int";
const VIEWER_STAFF = "$viewerStaff::int = 1";

export const userStaffSql = (user: string) => `EXISTS (
  SELECT 1 FROM user_roles vs JOIN roles vs_r ON vs_r.id = vs.role_id
  WHERE vs.user_id = ${user} AND vs_r.permissions::jsonb @> '["dashboard"]'::jsonb)`;

const roleMatch = (table: string, key: string, ref: string, user: string) =>
  `EXISTS (SELECT 1 FROM ${table} vr JOIN user_roles vu ON vu.role_id = vr.role_id
    WHERE vr.${key} = ${ref} AND vu.user_id = ${user})`;

const boardRule = (board: string, user: string) =>
  `(${board}.visibility = 'public' OR (${user} IS NOT NULL AND (${board}.visibility = 'members'
    OR (${board}.visibility = 'roles' AND ${roleMatch("board_view_roles", "board_id", `${board}.id`, user)}))))`;

const postRule = (post: string, user: string) =>
  `(${post}.visibility = 'public' OR (${post}.visibility = 'roles' AND ${user} IS NOT NULL
    AND ${roleMatch("post_view_roles", "post_id", `${post}.id`, user)}))`;

export function boardVisibleSql(board: string, user = VIEWER_ID, staff = VIEWER_STAFF): string {
  return `(${staff} OR ${boardRule(board, user)})`;
}

export function postVisibleSql(
  post: string,
  board: string,
  user = VIEWER_ID,
  staff = VIEWER_STAFF,
): string {
  return `(${staff} OR (${boardRule(board, user)} AND ${postRule(post, user)}))`;
}

export function postIdVisibleSql(postId: string, user = VIEWER_ID, staff = VIEWER_STAFF): string {
  return `EXISTS (SELECT 1 FROM posts vp JOIN boards vb ON vb.id = vp.board_id
    WHERE vp.id = ${postId} AND ${postVisibleSql("vp", "vb", user, staff)})`;
}

export const userSeesPostSql = (postId: string, user: string) =>
  postIdVisibleSql(postId, user, userStaffSql(user));

export function publicPostSql(post: string, board: string): string {
  return `(${post}.visibility = 'public' AND ${board}.visibility = 'public')`;
}

const viewPost = db.query<{ ok: boolean }>(`SELECT ${postIdVisibleSql("$post::int")} AS ok`);
const viewBoard = db.query<{ ok: boolean }>(
  `SELECT EXISTS (SELECT 1 FROM boards b WHERE b.slug = $slug AND ${boardVisibleSql("b")}) AS ok`,
);
const userViewPost = db.query<{ ok: boolean }>(
  `SELECT ${userSeesPostSql("$post::int", "$user::int")} AS ok`,
);
const publicPost = db.query<{ ok: boolean }>(
  `SELECT EXISTS (SELECT 1 FROM posts p JOIN boards b ON b.id = p.board_id
    WHERE p.id = ? AND ${publicPostSql("p", "b")}) AS ok`,
);

export async function canViewPost(viewer: Viewer, postId: number): Promise<boolean> {
  return Boolean((await viewPost.get({ post: postId, ...viewerParams(viewer) }))?.ok);
}

export async function canViewBoard(viewer: Viewer, slug: string): Promise<boolean> {
  return Boolean((await viewBoard.get({ slug, ...viewerParams(viewer) }))?.ok);
}

export async function userCanViewPost(userId: number, postId: number): Promise<boolean> {
  return Boolean((await userViewPost.get({ post: postId, user: userId }))?.ok);
}

export async function isPublicPost(postId: number): Promise<boolean> {
  return Boolean((await publicPost.get(postId))?.ok);
}

export function isBoardVisibility(value: unknown): value is BoardVisibility {
  return BOARD_VISIBILITIES.includes(value as BoardVisibility);
}

export function isPostVisibility(value: unknown): value is PostVisibility {
  return POST_VISIBILITIES.includes(value as PostVisibility);
}

const postExists = db.query<{ id: number }>("SELECT id FROM posts WHERE id = ?");
const POST_PATH = /^\/api(?:\/v1)?\/posts\/(\d{1,10})(?:\/|$)/;

export function postPathId(path: string): number | null {
  const match = POST_PATH.exec(path);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647 ? id : null;
}

const POST_SEGMENT = /^\/api(?:\/v1)?\/posts\/([^/]+)(?:\/|$)/;

// The routes read ids with Number(), so "+5", "5.0", "0x5", " 5" or "%2B5" would still
// reach post 5. Only plain digits are checked against visibility, so refuse the rest.
export function isOddPostId(path: string): boolean {
  const segment = POST_SEGMENT.exec(path)?.[1];
  if (segment === undefined || postPathId(path) !== null) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return false;
  }
  return decoded.trim() !== "" && Number.isFinite(Number(decoded));
}

export const guardPostPaths: MiddlewareHandler<AppEnv> = createMiddleware<AppEnv>(
  async (c, next) => {
    const id = postPathId(c.req.path);
    if (id === null) {
      if (isOddPostId(c.req.path)) return c.json({ error: "Not found" }, 404);
      return next();
    }
    if (await canViewPost(viewerOf(c), id)) return next();
    if (!(await postExists.get(id))) return next();
    return c.json({ error: "Not found" }, 404);
  },
);

const listBoardRoles = db.query<{ board_id: number; role_id: number }>(
  "SELECT board_id, role_id FROM board_view_roles ORDER BY board_id, role_id",
);
const listPostRoles = db.query<{ role_id: number; name: string }>(
  `SELECT r.id AS role_id, r.name FROM post_view_roles pr JOIN roles r ON r.id = pr.role_id
   WHERE pr.post_id = ? ORDER BY r.position, r.id`,
);

export async function boardRoleMap(): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>();
  for (const row of await listBoardRoles.all()) {
    const list = map.get(row.board_id) ?? [];
    list.push(row.role_id);
    map.set(row.board_id, list);
  }
  return map;
}

export async function postRoles(postId: number): Promise<{ id: number; name: string }[]> {
  return (await listPostRoles.all(postId)).map((row) => ({ id: row.role_id, name: row.name }));
}

const roleExists = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM roles WHERE id = ANY (SELECT value::int FROM jsonb_array_elements_text(?::text::jsonb))",
);

export async function knownRoles(ids: number[]): Promise<boolean> {
  if (!ids.length) return true;
  return ((await roleExists.get(JSON.stringify(ids)))?.n ?? 0) === ids.length;
}

const clearPostRoles = db.query("DELETE FROM post_view_roles WHERE post_id = ?");
const addPostRole = db.query(
  "INSERT INTO post_view_roles (post_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
);
const setPostVisibility = db.query("UPDATE posts SET visibility = ? WHERE id = ?");

export async function savePostVisibility(
  postId: number,
  visibility: PostVisibility,
  roleIds: number[],
): Promise<void> {
  await setPostVisibility.run(visibility, postId);
  await clearPostRoles.run(postId);
  if (visibility !== "roles") return;
  for (const roleId of new Set(roleIds)) await addPostRole.run(postId, roleId);
}

const clearBoardRoles = db.query("DELETE FROM board_view_roles WHERE board_id = ?");
const addBoardRole = db.query(
  "INSERT INTO board_view_roles (board_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
);
const setBoardVisibility = db.query("UPDATE boards SET visibility = ? WHERE id = ?");

export async function saveBoardVisibility(
  boardId: number,
  visibility: BoardVisibility,
  roleIds: number[],
): Promise<void> {
  await setBoardVisibility.run(visibility, boardId);
  await clearBoardRoles.run(boardId);
  if (visibility !== "roles") return;
  for (const roleId of new Set(roleIds)) await addBoardRole.run(boardId, roleId);
}

interface Audience {
  board_id: number;
  board_visibility: string;
  visibility: string;
  board_roles: unknown;
  post_roles: unknown;
}

const findAudience = db.query<Audience>(
  `SELECT p.board_id, b.visibility AS board_visibility, p.visibility,
          COALESCE((SELECT jsonb_agg(role_id) FROM board_view_roles WHERE board_id = b.id), '[]'::jsonb) AS board_roles,
          COALESCE((SELECT jsonb_agg(role_id) FROM post_view_roles WHERE post_id = p.id), '[]'::jsonb) AS post_roles
   FROM posts p JOIN boards b ON b.id = p.board_id WHERE p.id = ?`,
);

export function readIds(value: unknown): number[] {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
}

const RANK: Record<string, number> = { public: 0, members: 1, roles: 2, staff: 3 };

function narrower(
  source: { level: string; roles: number[] },
  target: { level: string; roles: number[] },
): boolean {
  if (source.level === "public") return true;
  if (target.level === "staff") return true;
  if (source.level === "staff") return false;
  if (source.level === "members") return (RANK[target.level] ?? 0) >= RANK.members!;
  if (target.level !== "roles") return false;
  return target.roles.every((id) => source.roles.includes(id));
}

export async function mergeKeepsPrivacy(sourceId: number, targetId: number): Promise<boolean> {
  const [source, target] = [await findAudience.get(sourceId), await findAudience.get(targetId)];
  if (!source || !target) return false;
  const post = narrower(
    { level: source.visibility, roles: readIds(source.post_roles) },
    { level: target.visibility, roles: readIds(target.post_roles) },
  );
  if (!post) return false;
  if (target.visibility === "staff") return true;
  return narrower(
    { level: source.board_visibility, roles: readIds(source.board_roles) },
    { level: target.board_visibility, roles: readIds(target.board_roles) },
  );
}
