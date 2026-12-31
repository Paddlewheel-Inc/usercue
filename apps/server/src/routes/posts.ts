import {
  type AuthorKind,
  FIELD_LIMITS,
  isDateOnly,
  isEmptyHtml,
  LIMITS,
  MESSAGE_LIMITS,
  markShownAnswers,
  type Permission,
  POST_VISIBILITIES,
  PRIORITY_LEVELS,
  requirementProblem,
  SORTS,
  STAFF_SORTS,
  STATUSES,
  type Status,
  sanitizeHtml,
  stripHtml,
  TRENDING_DAYS,
  VOTE_LIMIT_CODE,
} from "@usercue/shared";
import { type Context, Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { automodRefusal, checkAutomod, reportAutomod } from "../automod";
import { runAutoReplies } from "../autoreplies";
import {
  fieldValuesSql,
  loadBoardForm,
  preparePost,
  readPostFields,
  saveFieldValues,
  visibleAnswers,
} from "../boardForm";
import { checkCaptcha } from "../captcha";
import { type CommentLock, commentLock, commentLockSql } from "../commentLock";
import { type Cooldown, claimCooldown, cooldownFor, cooldownRefusal } from "../cooldowns";
import { type CommentRow, db, type PostRow } from "../db";
import {
  autoFollow,
  noteVoteChange,
  notifyBoardFollowers,
  notifyStaffComment,
  queueStatusNotice,
} from "../followers";
import { markPrivateChange } from "../live";
import { notifyMentions } from "../mentions";
import { redirectTarget } from "../merge";
import { sendMessage } from "../messages";
import {
  type AppEnv,
  authenticateApiKey,
  clientIp,
  rateLimit,
  requirePermission,
  requireUser,
} from "../middleware";
import { notifyComment, notifyNewPost, notifyStatusChange, refreshPostMessage } from "../notify";
import { publicOrigin } from "../oauth";
import { pmPostCreated, pmStatusChanged } from "../pm";
import { fixedWindow } from "../request-limit";
import {
  commentVersions,
  deleteCommentRevision,
  deletePostRevision,
  editComment,
  postVersions,
  recordPostEdit,
} from "../revisions";
import {
  hasPermission,
  parsePermissions,
  type RoleRef,
  readRoles,
  userPermissionsSql,
  userRolesSql,
} from "../roles";
import { queueShipped } from "../shipping";
import { tagIdsForBoard, tagProblem } from "../tagBoards";
import { optionalStepUpError } from "../two-factor";
import { vValidator } from "../validator";
import {
  canViewBoard,
  GUEST,
  isPostVisibility,
  isPublicPost,
  knownRoles,
  postVisibleSql,
  savePostVisibility,
  type Viewer,
  viewerOf,
  viewerParams,
} from "../visibility";
import { changeVote, toggleVote, votedSql } from "../voting";
import { emitWebhook, webhookPost } from "../webhooks";
import { createPostTask } from "../work";
import { findPrivateStatus, findPublicStatus, findWorkflowStatus, workflowFor } from "../workflow";
import {
  assignmentMode,
  changelogFlags,
  customerTagMode,
  getWorkspace,
  guestsAllowed,
  listAssignableStaff,
  pickNextAssignee,
  triageEnabledFor,
} from "../workspace";
import { requiredRuleIds } from "./rules";

const text = (max: number) => v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(max));
const numberParam = (min: number, max: number) =>
  v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(min), v.maxValue(max));

const dateParam = v.pipe(v.string(), v.check(isDateOnly, "Use a valid date"));

const listQuery = v.object({
  category: v.optional(v.picklist(STATUSES)),
  overview: v.optional(v.picklist(["wanted", "assigned"])),
  board: v.optional(v.pipe(v.string(), v.maxLength(80))),
  status: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(80))),
  sort: v.optional(v.picklist(SORTS), "top"),
  q: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(100))),
  tag: v.optional(
    v.pipe(
      v.string(),
      v.regex(/^\d+(,\d+){0,7}$/),
      v.check(
        (value) => value.split(",").every((id) => Number(id) > 0 && Number(id) <= 2_147_483_647),
        "Use tag IDs from 1 to 2147483647.",
      ),
    ),
  ),
  tagMode: v.optional(v.picklist(["any", "all"]), "any"),
  assignee: v.optional(v.union([v.literal("none"), numberParam(1, 2_147_483_647)])),
  author: v.optional(
    v.pipe(
      v.string(),
      v.trim(),
      v.maxLength(60),
      v.check(
        (value) => !/^\d+$/.test(value) || Number(value) <= 2_147_483_647,
        "Author ID is too high. Use at most 2147483647.",
      ),
    ),
  ),
  createdAfter: v.optional(dateParam),
  createdBefore: v.optional(dateParam),
  minVotes: v.optional(numberParam(0, 1_000_000), "0"),
  archived: v.optional(v.picklist(["include", "only"])),
  privateStatus: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(80))),
  visibility: v.optional(v.picklist(["public", "private"])),
  limit: v.optional(numberParam(1, 100), "50"),
  offset: v.optional(numberParam(0, 2_147_483_647), "0"),
});

const fieldAnswer = v.nullable(
  v.union([v.pipe(v.string(), v.maxLength(FIELD_LIMITS.longText + 100)), v.number(), v.boolean()]),
);

const createPost = v.object({
  board: v.pipe(v.string(), v.maxLength(80)),
  title: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(LIMITS.title))),
  body: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(LIMITS.body)), ""),
  name: v.optional(text(LIMITS.name)),
  tagIds: v.optional(v.array(v.pipe(v.number(), v.integer(), v.minValue(1)))),
  captchaToken: v.optional(v.pipe(v.string(), v.maxLength(2000))),
  acceptedRuleIds: v.optional(v.array(v.pipe(v.number(), v.integer(), v.minValue(1))), []),
  fields: v.optional(
    v.pipe(
      v.record(v.pipe(v.string(), v.regex(/^\d{1,10}$/)), fieldAnswer),
      v.check((value) => Object.keys(value).length <= FIELD_LIMITS.count, "Too many fields"),
    ),
  ),
  visibility: v.optional(v.picklist(POST_VISIBILITIES)),
  roleIds: v.optional(
    v.pipe(v.array(v.pipe(v.number(), v.integer(), v.minValue(1))), v.maxLength(50)),
  ),
});

const updatePost = v.object({
  board: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(80))),
  status: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(80))),
  privateStatus: v.optional(v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(80)))),
  title: v.optional(text(LIMITS.title)),
  body: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(LIMITS.body))),
  assigneeId: v.optional(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1)))),
  tagIds: v.optional(v.array(v.pipe(v.number(), v.integer(), v.minValue(1)))),
  impact: v.optional(v.nullable(v.picklist(PRIORITY_LEVELS))),
  effort: v.optional(v.nullable(v.picklist(PRIORITY_LEVELS))),
  captchaToken: v.optional(v.pipe(v.string(), v.maxLength(2000))),
});

export function postPatchDenied(
  permissions: Permission[],
  patch: v.InferOutput<typeof updatePost>,
): string | null {
  const statusKeys = ["status", "assigneeId", "privateStatus"];
  const statusFields = statusKeys.some((key) => patch[key as keyof typeof patch] !== undefined);
  const editFields = (Object.keys(patch) as (keyof typeof patch)[]).some(
    (key) => !statusKeys.includes(key) && key !== "captchaToken" && patch[key] !== undefined,
  );
  if (statusFields && !hasPermission(permissions, "change_post_status")) {
    return "You need the Change post status permission.";
  }
  if (editFields && !hasPermission(permissions, "manage_posts")) {
    return "You need the Edit posts permission.";
  }
  return null;
}

const AUTHOR_FIELDS = new Set(["title", "body", "captchaToken"]);

export function ownContentOnly(patch: v.InferOutput<typeof updatePost>): boolean {
  const keys = (Object.keys(patch) as (keyof typeof patch)[]).filter(
    (key) => patch[key] !== undefined,
  );
  return (
    (patch.title !== undefined || patch.body !== undefined) &&
    keys.every((key) => AUTHOR_FIELDS.has(key))
  );
}

const commentEdit = v.object({
  body: text(LIMITS.comment),
  captchaToken: v.optional(v.pipe(v.string(), v.maxLength(2000))),
});

const createComment = v.object({
  body: text(LIMITS.comment),
  name: v.optional(text(LIMITS.name)),
  parentId: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
  status: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(80))),
  captchaToken: v.optional(v.pipe(v.string(), v.maxLength(2000))),
});

const idParam = v.object({ id: numberParam(1, Number.MAX_SAFE_INTEGER) });
const commentParam = v.object({
  id: numberParam(1, Number.MAX_SAFE_INTEGER),
  commentId: numberParam(1, Number.MAX_SAFE_INTEGER),
});
const revisionParam = v.object({
  id: numberParam(1, Number.MAX_SAFE_INTEGER),
  revisionId: numberParam(1, Number.MAX_SAFE_INTEGER),
});
const commentRevisionParam = v.object({
  id: numberParam(1, Number.MAX_SAFE_INTEGER),
  commentId: numberParam(1, Number.MAX_SAFE_INTEGER),
  revisionId: numberParam(1, Number.MAX_SAFE_INTEGER),
});

const POST_COLUMNS = `
  p.id, p.title, p.body, p.status,
  p.author_name, p.author_id, p.vote_count, p.comment_count, p.created_at, p.edited_at,
  p.assignee_id, p.pinned_at, p.archived_at,
  p.visibility, p.private_status, b.visibility AS board_visibility,
  ${commentLockSql("p")} AS comment_lock,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', vr.id, 'name', vr.name) ORDER BY vr.position, vr.id)
    FROM post_view_roles pvr JOIN roles vr ON vr.id = pvr.role_id
    WHERE pvr.post_id = p.id
  ), '[]'::jsonb) AS visible_roles,
  b.slug AS board, b.name AS board_name,
  b.form_mode AS board_form_mode, b.post_template AS board_template, b.form_title AS board_title_pattern,
  author.avatar_url AS author_avatar,
  author.kind AS author_kind,
  ${userRolesSql("author.id")} AS author_roles,
  ${userPermissionsSql("author.id")} AS author_role_perms,
  assignee.name AS assignee_name,
  assignee.avatar_url AS assignee_avatar,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color) ORDER BY t.name)
    FROM post_tags pt
    JOIN tags t ON t.id = pt.tag_id
    WHERE pt.post_id = p.id
  ), '[]'::jsonb) AS tags,
  ${fieldValuesSql("p.id")} AS fields,
  CASE WHEN ${votedSql("p.id")} THEN 1 ELSE 0 END AS voted`;

type PostListRow = PostRow & {
  edited_at: number | null;
  pinned_at: number | null;
  archived_at: number | null;
  comment_lock: CommentLock;
  visibility: string;
  private_status: string | null;
  board_visibility: string;
  visible_roles: unknown;
  board: string;
  board_name: string;
  board_form_mode: number;
  board_template: string;
  board_title_pattern: string;
  author_avatar: string | null;
  author_kind: string | null;
  author_roles: unknown;
  author_role_perms: string | null;
  assignee_name: string | null;
  assignee_avatar: string | null;
  tags: unknown;
  fields: unknown;
  voted: 0 | 1 | boolean;
};

const POST_FROM = `posts p JOIN boards b ON b.id = p.board_id LEFT JOIN users author ON author.id = p.author_id LEFT JOIN users assignee ON assignee.id = p.assignee_id`;

const listPosts = db.query<PostListRow>(`
  SELECT ${POST_COLUMNS}
  FROM ${POST_FROM}
  WHERE ${postVisibleSql("p", "b")}
    AND ($board::text IS NULL OR b.slug = $board)
    AND ($status::text IS NULL OR p.status = $status)
    AND ($privateStatus::text IS NULL OR p.private_status = $privateStatus)
    AND ($restricted::text IS NULL
      OR ($restricted = 'private') = (p.visibility <> 'public' OR b.visibility <> 'public'))
    AND ($overview::text IS NULL OR p.status IN (
      SELECT id FROM workflow_statuses WHERE category IN ('open','planned')
         OR ($overview = 'assigned' AND category = 'in_progress')
    ))
    AND ($category::text IS NULL OR p.status IN (SELECT id FROM workflow_statuses WHERE category = $category))
    AND ($q::text IS NULL OR p.title ILIKE $q ESCAPE '\\' OR p.body ILIKE $q ESCAPE '\\'
      OR ($fieldSearch::int = 1 AND EXISTS (
        SELECT 1 FROM post_field_values fv WHERE fv.post_id = p.id AND fv.value ILIKE $q ESCAPE '\\'
      )))
    AND ($tags::text IS NULL OR EXISTS (
      SELECT 1 FROM post_tags pt
      WHERE pt.post_id = p.id
        AND pt.tag_id = ANY (SELECT value::int FROM jsonb_array_elements_text($tags::jsonb))
    ))
    AND ($tagMode::text != 'all' OR $tags::text IS NULL OR (
      SELECT COUNT(DISTINCT pt.tag_id) FROM post_tags pt
      WHERE pt.post_id = p.id
        AND pt.tag_id = ANY (SELECT value::int FROM jsonb_array_elements_text($tags::jsonb))
    ) = $tagCount::int)
    AND ($assignee::int IS NULL OR p.assignee_id = $assignee::int)
    AND ($unassigned::int = 0 OR p.assignee_id IS NULL)
    AND ($authorId::int IS NULL OR p.author_id = $authorId::int)
    AND ($guestAuthors::int = 0 OR p.author_id IS NULL)
    AND ($authorName::text IS NULL OR p.author_name ILIKE $authorName ESCAPE '\\')
    AND ($createdAfter::bigint IS NULL OR p.created_at >= $createdAfter::bigint)
    AND ($createdBefore::bigint IS NULL OR p.created_at <= $createdBefore::bigint)
    AND p.vote_count >= $minVotes::int
    AND CASE $archived::text
      WHEN 'include' THEN TRUE
      WHEN 'only' THEN p.archived_at IS NOT NULL
      ELSE p.archived_at IS NULL
    END
  ORDER BY
    CASE WHEN $pinFirst::int = 1 AND p.pinned_at IS NOT NULL THEN 0 ELSE 1 END,
    CASE WHEN $pinFirst::int = 1 THEN p.pinned_at END ASC NULLS LAST,
    CASE WHEN $sort::text = 'top' THEN p.vote_count END DESC,
    CASE WHEN $sort::text = 'trending' THEN (
      SELECT COUNT(*) FROM votes tv
      WHERE tv.post_id = p.id AND tv.voter_id NOT LIKE 'import:%' AND tv.created_at >= $trendingSince::bigint
    ) END DESC,
    CASE WHEN $sort::text = 'trending' THEN p.vote_count END DESC,
    CASE WHEN $sort::text = 'discussed' THEN p.comment_count END DESC,
    CASE WHEN $sort::text = 'priority' THEN (p.vote_count + 1)::float * p.impact / p.effort END DESC NULLS LAST,
    p.created_at DESC, p.id DESC
  LIMIT $limit::int OFFSET $offset::int`);

const getPost = db.query<PostListRow>(`
  SELECT ${POST_COLUMNS}
  FROM ${POST_FROM}
  WHERE p.id = $id AND ${postVisibleSql("p", "b")}`);

const statusCounts = db.query<{ status: Status; count: number }>(`
  SELECT p.status, COUNT(*)::int AS count
  FROM posts p JOIN boards b ON b.id = p.board_id
  WHERE ($board::text IS NULL OR b.slug = $board)
    AND p.archived_at IS NULL
    AND ${postVisibleSql("p", "b")}
  GROUP BY p.status`);

const authorOptions = db.query<{ id: number | null; name: string }>(`
  SELECT id, name
  FROM (
    SELECT DISTINCT p.author_id AS id, p.author_name AS name, (p.author_id IS NULL) AS guest
    FROM posts p JOIN boards b ON b.id = p.board_id
    WHERE ($board::text IS NULL OR b.slug = $board) AND ${postVisibleSql("p", "b")}
  ) AS authors
  ORDER BY guest, name
  LIMIT 100`);

export type CommentListRow = CommentRow & {
  edited_at: number | null;
  pinned_at: number | null;
  author_avatar: string | null;
  author_kind: string | null;
  author_roles: unknown;
  author_role_perms: string | null;
};

export const COMMENT_SELECT = `SELECT c.id, c.post_id, c.parent_id, c.author_name, c.author_id, c.body, c.is_team, c.created_at, c.edited_at, c.pinned_at,
          COALESCE(NULLIF(c.author_avatar, ''), u.avatar_url) AS author_avatar, u.kind AS author_kind,
          ${userRolesSql("u.id")} AS author_roles,
          ${userPermissionsSql("u.id")} AS author_role_perms
   FROM comments c
   LEFT JOIN users u ON u.id = c.author_id`;

const listComments = db.query<CommentListRow>(
  `${COMMENT_SELECT}
   WHERE c.post_id = ?
   ORDER BY c.created_at, c.id`,
);
const getComment = db.query<CommentListRow>(`${COMMENT_SELECT} WHERE c.id = ?`);
const findComment = db.query<{
  id: number;
  post_id: number;
  parent_id: number | null;
  author_id: number | null;
  author_name: string;
}>("SELECT id, post_id, parent_id, author_id, author_name FROM comments WHERE id = ?");

const findShippedEntry = db.query<{ id: number; title: string; published_at: number }>(
  `SELECT e.id, e.title, e.published_at
   FROM changelog_entries e
   JOIN changelog_posts cp ON cp.entry_id = e.id
   WHERE cp.post_id = ?
     AND e.published_at IS NOT NULL
     AND e.published_at <= EXTRACT(EPOCH FROM NOW())::BIGINT
   ORDER BY e.published_at DESC, e.id DESC
   LIMIT 1`,
);

const findPlannedEntry = db.query<{ id: number; title: string; published_at: number | null }>(
  `SELECT e.id, e.title, e.published_at
   FROM changelog_entries e
   JOIN changelog_posts cp ON cp.entry_id = e.id
   WHERE cp.post_id = ?
     AND (e.published_at IS NULL OR e.published_at > EXTRACT(EPOCH FROM NOW())::BIGINT)
   ORDER BY e.published_at ASC NULLS LAST, e.id ASC
   LIMIT 1`,
);

async function changelogLinksFor(postId: number) {
  if (!(await changelogFlags()).enabled) return { shippedIn: null, plannedIn: null };
  const [entry, planned] = await Promise.all([
    findShippedEntry.get(postId),
    findPlannedEntry.get(postId),
  ]);
  return {
    shippedIn: entry ? { id: entry.id, title: entry.title, publishedAt: entry.published_at } : null,
    plannedIn: planned
      ? { id: planned.id, title: planned.title, scheduledFor: planned.published_at }
      : null,
  };
}

const boardBySlug = db.query<{ id: number }>("SELECT id FROM boards WHERE slug = ?");
const postExists = db.query<{ id: number }>("SELECT id FROM posts WHERE id = ?");

const insertPost = db.query<{ id: number }>(
  "INSERT INTO posts (board_id, title, body, author_name, author_id) VALUES (?, ?, ?, ?, ?) RETURNING id",
);
const VOTERS_SHOWN = 12;
const voterNames = `FROM votes v
   LEFT JOIN users u ON u.id = v.user_id
   LEFT JOIN identities i ON i.visitor_id = v.voter_id
   WHERE v.post_id = ?`;
const countVoters = db.query<{ total: number; named: number }>(
  `SELECT COUNT(*)::int AS total, (COUNT(*) FILTER (WHERE COALESCE(u.name, i.name) <> ''))::int AS named
   ${voterNames}`,
);
const listVoters = db.query<{ name: string; avatar_url: string | null }>(
  `SELECT COALESCE(u.name, i.name) AS name, u.avatar_url
   ${voterNames} AND COALESCE(u.name, i.name) <> ''
   ORDER BY v.created_at DESC, v.voter_id
   LIMIT ${VOTERS_SHOWN}`,
);
const insertComment = db.query<CommentListRow>(
  `INSERT INTO comments (post_id, parent_id, author_name, body, is_team, author_id)
   VALUES (?, ?, ?, ?, ?, ?)
   RETURNING id, post_id, parent_id, author_name, author_id, body, is_team, created_at, edited_at, pinned_at,
     CAST(NULL AS TEXT) AS author_avatar,
     CAST(NULL AS TEXT) AS author_kind,
     CAST(NULL AS TEXT) AS author_roles,
     CAST(NULL AS TEXT) AS author_role_perms`,
);
const bumpComments = db.query("UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?");
const deleteComment = db.query("DELETE FROM comments WHERE id = ? AND post_id = ?");
const recountComments = db.query(
  "UPDATE posts SET comment_count = (SELECT COUNT(*)::int FROM comments WHERE post_id = ?) WHERE id = ?",
);
const removePost = db.query("DELETE FROM posts WHERE id = ?");

const addComment = (
  postId: number,
  parentId: number | null,
  author: string,
  body: string,
  isTeam: boolean,
  authorId: number | null,
  avatarUrl: string | null,
  roles: RoleRef[],
  cooldown: Cooldown | null,
  bot = false,
  lockPost = false,
) =>
  db.transaction(async () => {
    const wait = await claimCooldown(cooldown);
    if (wait > 0) return { wait, row: undefined, status: undefined };
    const locked = lockPost ? await findPostStatus.get(postId) : undefined;
    const comment = await insertComment.get(
      postId,
      parentId,
      author,
      body,
      isTeam ? 1 : 0,
      authorId,
    );
    await bumpComments.run(postId);
    return {
      wait,
      status: locked?.status,
      row: comment
        ? {
            ...comment,
            author_avatar: avatarUrl,
            author_kind: authorId === null ? null : bot ? "bot" : "person",
            author_roles: roles,
            author_role_perms: isTeam ? '["dashboard"]' : null,
          }
        : comment,
    };
  });

const removeComment = (postId: number, commentId: number) =>
  db.transaction(async () => {
    await deleteComment.run(commentId, postId);
    await recountComments.run(postId, postId);
  });

function authorKind(row: { author_id: number | null; author_kind: string | null }): AuthorKind {
  if (row.author_id === null || row.author_kind === null) return "guest";
  return row.author_kind === "bot" ? "bot" : "person";
}

function roleBadges(roles: unknown, permissions: string | null) {
  if (!hasPermission(parsePermissions(permissions), "dashboard")) return [];
  return readRoles(roles);
}

function readRoleRefs(value: unknown): { id: number; name: string }[] {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const role = item as { id?: unknown; name?: unknown } | null;
    if (!role || typeof role.name !== "string") return [];
    const id = Number(role.id);
    return Number.isSafeInteger(id) ? [{ id, name: role.name }] : [];
  });
}

const serialize = (row: PostListRow, viewer: Viewer | "all") => {
  const staff = viewer !== "all" && viewer.staff;
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    status: row.status,
    privateStatus: staff ? (row.private_status ?? null) : null,
    visibility: isPostVisibility(row.visibility) ? row.visibility : "staff",
    visibleRoles: staff ? readRoleRefs(row.visible_roles) : [],
    boardVisibility: row.board_visibility,
    authorName: row.author_name,
    authorId: row.author_id,
    authorAvatar: row.author_avatar || null,
    authorKind: authorKind(row),
    authorRoles: roleBadges(row.author_roles, row.author_role_perms),
    pinned: row.pinned_at !== null,
    archived: row.archived_at !== null,
    commentLock: row.comment_lock ?? null,
    voteCount: row.vote_count,
    commentCount: row.comment_count,
    createdAt: row.created_at,
    editedAt: row.edited_at ?? null,
    board: row.board,
    boardName: row.board_name,
    voted: row.voted === 1 || row.voted === true,
    tags: readTags(row.tags),
    fields: markShownAnswers(
      visibleAnswers(
        readPostFields(row.fields),
        viewer === "all" ? "all" : { staff: viewer.staff, userId: viewer.id },
        row.author_id,
      ),
      {
        form: row.board_form_mode === 1,
        template: row.board_template,
        titlePattern: row.board_title_pattern,
      },
      row,
    ),
    assignee: row.assignee_id
      ? {
          id: row.assignee_id,
          name: row.assignee_name ?? "Staff",
          avatarUrl: row.assignee_avatar || null,
        }
      : null,
  };
};

export const serializeComment = (row: CommentListRow) => ({
  id: row.id,
  parentId: row.parent_id,
  authorName: row.author_name,
  authorId: row.author_id,
  authorAvatar: row.author_avatar || null,
  authorKind: authorKind(row),
  authorRoles: roleBadges(row.author_roles, row.author_role_perms),
  body: row.body,
  isTeam: row.is_team === 1,
  createdAt: row.created_at,
  editedAt: row.edited_at ?? null,
  pinned: row.pinned_at != null,
});

function readTags(value: unknown): { id: number; name: string; color: string }[] {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as { id?: unknown; name?: unknown; color?: unknown };
    const id =
      typeof row.id === "number"
        ? row.id
        : typeof row.id === "bigint"
          ? Number(row.id)
          : typeof row.id === "string" && /^\d+$/.test(row.id)
            ? Number(row.id)
            : null;
    if (id === null || typeof row.name !== "string" || typeof row.color !== "string") return [];
    return [{ id, name: row.name, color: row.color }];
  });
}

interface StatusChangeRow {
  id: number;
  status: Status;
  actor_name: string;
  actor_avatar: string | null;
  created_at: number;
}

const listStatusChanges = db.query<StatusChangeRow & { private: number }>(
  `SELECT s.id, s.status, s.actor_name, s.created_at, u.avatar_url AS actor_avatar,
     COALESCE(w.private, 0) AS private
   FROM status_changes s
   LEFT JOIN users u ON u.id = s.actor_id
   LEFT JOIN workflow_statuses w ON w.id = s.status
   WHERE s.post_id = ?
   ORDER BY s.created_at, s.id`,
);
const insertStatusChange = db.query(
  "INSERT INTO status_changes (post_id, status, actor_id, actor_name) VALUES (?, ?, ?, ?)",
);
const findPostStatus = db.query<{ status: Status }>(
  "SELECT status FROM posts WHERE id = ? FOR UPDATE",
);
const findPostAuthor = db.query<{ author_id: number | null }>(
  "SELECT author_id FROM posts WHERE id = ?",
);
const findPostMeta = db.query<{
  id: number;
  title: string;
  body: string;
  author_name: string;
  author_avatar: string | null;
  author_kind: string | null;
  status: Status;
  board_name: string;
  vote_count: number;
}>(
  `SELECT p.id, p.title, p.body, p.author_name, p.status, p.vote_count, b.name AS board_name,
          COALESCE(u.avatar_url, '') AS author_avatar, u.kind AS author_kind
   FROM posts p
   JOIN boards b ON b.id = p.board_id
   LEFT JOIN users u ON u.id = p.author_id
   WHERE p.id = ?`,
);

const serializeChange = (row: StatusChangeRow) => ({
  id: row.id,
  status: row.status,
  actorName: row.actor_name,
  actorAvatar: row.actor_avatar || null,
  createdAt: row.created_at,
});

const findEditable = db.query<{
  author_id: number | null;
  archived_at: number | null;
  title: string;
  body: string;
  board: string;
}>(
  `SELECT p.author_id, p.archived_at, p.title, p.body, b.slug AS board
   FROM posts p JOIN boards b ON b.id = p.board_id
   WHERE p.id = ?`,
);

const setPrivateStatus = db.query("UPDATE posts SET private_status = ? WHERE id = ?");
const setAssignee = db.query("UPDATE posts SET assignee_id = ? WHERE id = ?");
const clearArchive = db.query("UPDATE posts SET archived_at = NULL WHERE id = ?");
const setBoard = db.query("UPDATE posts SET board_id = ? WHERE id = ?");
const boardOf = db.query<{ id: number }>("SELECT board_id AS id FROM posts WHERE id = ?");
const clearPostTags = db.query("DELETE FROM post_tags WHERE post_id = ?");
const insertPostTag = db.query("INSERT INTO post_tags (post_id, tag_id) VALUES (?, ?)");

const escapeLike = (s: string) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;
const dayStart = (date: string | undefined) =>
  date ? Math.floor(Date.parse(`${date}T00:00:00.000Z`) / 1000) : null;
const dayEnd = (date: string | undefined) => (date ? dayStart(date)! + 86_399 : null);

async function applyUpdate(
  id: number,
  patch: Pick<v.InferOutput<typeof updatePost>, "status" | "title" | "body" | "impact" | "effort">,
) {
  const sets: string[] = [];
  const values: Record<string, string | number | null> = { id };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    sets.push(`${key} = $${key}`);
    values[key] = value;
  }
  if (sets.length) await db.query(`UPDATE posts SET ${sets.join(", ")} WHERE id = $id`).run(values);
}

async function moveStatus(
  c: Context<AppEnv>,
  id: number,
  status: string,
  options: { mode: Awaited<ReturnType<typeof assignmentMode>>; assigning: boolean; path?: string },
) {
  const actor = c.get("user");
  const origin = publicOrigin(c);
  await insertStatusChange.run(id, status, actor?.id ?? null, actor?.name ?? "Team");
  await clearArchive.run(id);
  const shipped = await queueShipped(id, origin, options.path);
  const noticed = await queueStatusNotice(
    id,
    status,
    { id: actor?.id ?? null, name: actor?.name ?? "Team", avatar: actor?.avatarUrl },
    origin,
    options.path,
  );
  if (
    options.mode === "auto" &&
    !options.assigning &&
    (await findWorkflowStatus.get(status))?.category === "planned"
  ) {
    const next = await pickNextAssignee();
    if (next) await setAssignee.run(next.id, id);
  }
  return shipped || noticed;
}

async function createStatusTask(c: Context<AppEnv>, id: number, status: string) {
  const actor = c.get("user");
  if (!actor) return;
  const category = (await findWorkflowStatus.get(status))?.category;
  const workspace = await getWorkspace();
  if (category === "planned" && workspace.task_on_planned === 1) {
    await createPostTask(id, "todo", actor);
  } else if (category === "in_progress" && workspace.task_on_progress === 1) {
    await createPostTask(id, "in_progress", actor);
  }
}

function announceStatusMove(
  c: Context<AppEnv>,
  post: PostListRow,
  previousStatus: string,
  commented = false,
) {
  const origin = publicOrigin(c);
  const actorName = c.get("user")?.name ?? "Team";
  const summary = serialize(post, "all");
  void notifyStatusChange(origin, summary, actorName, commented);
  void pmStatusChanged(post.id, summary.status, origin);
  void emitWebhook("post.status_changed", {
    ...webhookPost(origin, summary),
    previousStatus,
    changedBy: actorName,
  });
}

const allowOwnPostEdit = fixedWindow(10, 60);

async function announcePostEdit(
  c: Context<AppEnv>,
  post: PostListRow,
  before: { author_id: number | null; title: string },
) {
  const origin = publicOrigin(c);
  const actor = c.get("user");
  const summary = serialize(post, "all");
  void refreshPostMessage(origin, summary);
  void emitWebhook("post.updated", {
    ...webhookPost(origin, summary),
    previousTitle: before.title,
    editedBy: actor?.name ?? "Team",
  });
  if (actor && before.author_id !== actor.id) {
    await recordAudit(c, "post.edited", `Edited post “${before.title}”`);
  }
}

const GUEST_VOTES_PER_WINDOW = 60;
const GUEST_VOTE_WINDOW = 3600;
const allowGuestVote = fixedWindow(GUEST_VOTES_PER_WINDOW, GUEST_VOTE_WINDOW);

export const posts = new Hono<AppEnv>()
  .get("/", vValidator("query", listQuery), async (c) => {
    const {
      board,
      status,
      category,
      overview,
      sort: requestedSort,
      q,
      tag,
      tagMode,
      assignee,
      author,
      createdAfter,
      createdBefore,
      minVotes,
      archived,
      privateStatus,
      visibility,
      limit,
      offset,
    } = c.req.valid("query");
    const viewer = viewerOf(c);
    const staff = viewer.staff;
    const archiveView = staff ? (archived ?? "exclude") : "exclude";
    const sort = STAFF_SORTS.includes(requestedSort) && !staff ? "top" : requestedSort;
    if (status && !(await findPublicStatus(status))) {
      return c.json({ error: "Unknown workflow status" }, 400);
    }
    if (privateStatus && (!staff || !(await findPrivateStatus(privateStatus)))) {
      return c.json({ error: "Unknown workflow status" }, 400);
    }
    const tagIds = tag ? tag.split(",").map(Number) : [];
    const authorId =
      author && /^\d+$/.test(author) && Number.isSafeInteger(Number(author))
        ? Number(author)
        : null;
    const rows = await listPosts.all({
      ...viewerParams(viewer),
      voter: c.get("visitorId"),
      user: c.get("user")?.id ?? null,
      board: board ?? null,
      status: status ?? null,
      privateStatus: privateStatus ?? null,
      restricted: staff ? (visibility ?? null) : null,
      category: category ?? null,
      overview: staff ? (overview ?? null) : null,
      q: q ? escapeLike(q) : null,
      fieldSearch: staff ? 1 : 0,
      tags: tagIds.length ? JSON.stringify(tagIds) : null,
      tagCount: tagIds.length,
      tagMode: tagIds.length > 1 ? tagMode : "any",
      assignee: staff && typeof assignee === "number" ? assignee : null,
      unassigned: staff && assignee === "none" ? 1 : 0,
      authorId,
      guestAuthors: author === "none" ? 1 : 0,
      authorName: author && authorId === null && author !== "none" ? escapeLike(author) : null,
      createdAfter: dayStart(createdAfter),
      createdBefore: dayEnd(createdBefore),
      minVotes,
      archived: archiveView,
      pinFirst: board && archiveView !== "only" ? 1 : 0,
      trendingSince: Math.floor(Date.now() / 1000) - TRENDING_DAYS * 86_400,
      sort,
      limit,
      offset,
    });
    return c.json(rows.map((row) => serialize(row, viewerOf(c))));
  })

  .get("/counts", async (c) => {
    const viewer = viewerOf(c);
    const rows = await statusCounts.all({
      ...viewerParams(viewer),
      board: c.req.query("board") ?? null,
    });
    const workflow = await workflowFor(false);
    const counts = Object.fromEntries(workflow.map((s) => [s.id, 0])) as Record<Status, number>;
    for (const row of rows) counts[row.status] = row.count;
    return c.json(counts);
  })

  .get("/authors", async (c) => {
    const rows = await authorOptions.all({
      ...viewerParams(viewerOf(c)),
      board: c.req.query("board") ?? null,
    });
    return c.json(rows.map((row) => ({ id: row.id, name: row.name })));
  })

  .post("/", authenticateApiKey, rateLimit(10, 60), vValidator("json", createPost), async (c) => {
    const {
      board,
      title,
      body,
      name,
      tagIds: rawTagIds,
      captchaToken,
      acceptedRuleIds,
      fields,
      visibility = "public",
      roleIds = [],
    } = c.req.valid("json");
    const team = c.get("user");
    const viewer = viewerOf(c);
    const identity = c.get("identity");
    const captchaFailure = await checkCaptcha(c, "posts", captchaToken);
    if (captchaFailure) return captchaFailure;
    if (team?.suspended) return c.json({ error: "Your account has been suspended." }, 403);
    if (!team && !identity && !(await guestsAllowed())) {
      return c.json({ error: "Sign in to share feedback" }, 403);
    }
    const author = team?.name ?? identity?.name ?? name;
    if (!author) return c.json({ error: "Enter your name." }, 400);

    const tags = await customerTagMode();
    const tagIds = tags.allowed ? [...new Set(rawTagIds ?? [])] : [];
    if (tagIds.length > 8) return c.json({ error: "A suggestion can have up to 8 tags." }, 400);

    const form = (await canViewBoard(viewer, board)) ? await loadBoardForm(board) : null;
    if (!form) return c.json({ error: "Board not found" }, 404);
    if (tags.required && !tagIds.length && (await tagIdsForBoard(form.boardId)).size) {
      return c.json({ error: "Choose a tag." }, 400);
    }
    const badTag = tagIds.length ? await tagProblem(tagIds, form.boardId) : null;
    if (badTag) return c.json({ error: badTag }, 400);
    if (visibility !== "public" && !hasPermission(team?.permissions, "manage_posts")) {
      return c.json({ error: "You need the Edit posts permission to make a private post." }, 403);
    }
    if (visibility === "roles" && !roleIds.length) {
      return c.json({ error: "Choose at least one role." }, 400);
    }
    if (visibility === "roles" && !(await knownRoles([...new Set(roleIds)]))) {
      return c.json({ error: "Unknown role." }, 400);
    }

    const exempt = Boolean(c.get("apiKeyId") || team?.staff);
    if (!exempt) {
      const accepted = new Set(acceptedRuleIds);
      const missing = (await requiredRuleIds(tagIds, form.boardId)).some(
        (ruleId) => !accepted.has(ruleId),
      );
      if (missing) return c.json({ error: "Agree to the suggestion rules before posting." }, 400);
    }

    const prepared = preparePost(form, { title, body, fields }, { enforceRequired: !exempt });
    if (!prepared.ok) return c.json({ error: prepared.error }, 400);
    const finalBody = sanitizeHtml(prepared.body ?? body ?? "");
    if (finalBody.length > LIMITS.body) {
      return c.json({ error: "The answers are too long to fit in one post." }, 400);
    }
    if (!exempt) {
      const unmet = requirementProblem(
        form.requirements,
        prepared.title,
        form.form ? null : finalBody,
        form.template,
      );
      if (unmet) return c.json({ error: unmet }, 400);
    }

    const flagged = await checkAutomod(c, "posts", [
      prepared.title,
      finalBody,
      author,
      ...prepared.values.map((item) => item.value),
    ]);
    if (flagged?.action === "block") return automodRefusal(c);

    const cooldown = await cooldownFor(c, "post");
    const created = await db.transaction(async () => {
      const wait = await claimCooldown(cooldown);
      if (wait > 0) return { wait } as const;
      const post = await insertPost.get(
        form.boardId,
        prepared.title,
        finalBody,
        author,
        team?.id ?? null,
      );
      if (!post) return undefined;
      if (visibility !== "public") await savePostVisibility(post.id, visibility, roleIds);
      await saveFieldValues(post.id, prepared.values);
      for (const tagId of tagIds) await insertPostTag.run(post.id, tagId);
      await changeVote(post.id, c.get("visitorId"), team?.id ?? null);
      await autoFollow(post.id, team?.id ?? null, "author");
      await insertStatusChange.run(post.id, "open", team?.id ?? null, author);
      return post;
    });
    if (created && "wait" in created) return cooldownRefusal(c, "post", created.wait);
    if (!created) return c.json({ error: "Could not create post" }, 500);
    if (flagged) await reportAutomod(created.id, null, flagged);

    const post = await getPost.get({
      ...viewerParams({ ...viewer, staff: true }),
      id: created.id,
      voter: c.get("visitorId"),
      user: team?.id ?? null,
    });
    if (!post) return c.json({ error: "Could not create post" }, 500);
    if (!(await isPublicPost(post.id))) markPrivateChange(c.req.raw);
    const origin = publicOrigin(c);
    void notifyNewPost(origin, serialize(post, GUEST));
    void notifyBoardFollowers(post.id, team?.id ?? null);
    void emitWebhook("post.created", webhookPost(origin, serialize(post, "all")));
    void pmPostCreated(post.id, origin);
    if (tagIds.length) await runAutoReplies(created.id, origin);
    return c.json(serialize(post, viewer), 201);
  })

  .get("/:id", vValidator("param", idParam), async (c) => {
    const requested = c.req.valid("param").id;
    const id = (await redirectTarget(requested)) ?? requested;
    const viewer = viewerOf(c);
    const post = await getPost.get({
      ...viewerParams(viewer),
      id,
      voter: c.get("visitorId"),
      user: c.get("user")?.id ?? null,
    });
    if (!post) return c.json({ error: "Not found" }, 404);

    const [commentRows, changeRows, changelogLinks] = await Promise.all([
      listComments.all(id),
      listStatusChanges.all(id),
      changelogLinksFor(id),
    ]);
    const comments = commentRows.map(serializeComment);
    const history = changeRows
      .filter((row) => viewer.staff || row.private !== 1)
      .map(serializeChange);
    return c.json({ ...serialize(post, viewer), comments, history, ...changelogLinks });
  })

  .post("/:id/vote", rateLimit(60, 60), vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const user = c.get("user");
    if (user?.suspended) return c.json({ error: "Your account has been suspended." }, 403);
    if (!user && !c.get("identity") && !(await guestsAllowed())) {
      return c.json({ error: "Sign in to vote" }, 403);
    }
    if (!user && !allowGuestVote(clientIp(c) ?? c.get("visitorId"))) {
      c.header("Retry-After", String(GUEST_VOTE_WINDOW));
      return c.json({ error: "Too many votes from this network. Try again later." }, 429);
    }
    const result = await toggleVote(id, c.get("visitorId"), user?.id ?? null);
    if (result.kind === "missing") return c.json({ error: "Not found" }, 404);
    if (result.kind === "limit") {
      return c.json(
        {
          error: "You are out of votes. Remove one or wait for a suggestion to ship.",
          code: VOTE_LIMIT_CODE,
        },
        409,
      );
    }

    await noteVoteChange(id, user?.id ?? null, result.voted);
    return c.json({ voteCount: result.voteCount, voted: result.voted });
  })

  .get("/:id/voters", rateLimit(120, 60), vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    if (!(await postExists.get(id))) return c.json({ error: "Not found" }, 404);
    const [counts, named] = await Promise.all([countVoters.get(id), listVoters.all(id)]);
    const total = counts?.total ?? 0;
    return c.json({
      total,
      anonymous: total - (counts?.named ?? 0),
      people: named.map((row) => ({
        name: row.name,
        avatarUrl: row.avatar_url || null,
      })),
    });
  })

  .post(
    "/:id/comments",
    rateLimit(20, 60),
    vValidator("param", idParam),
    vValidator("json", createComment),
    async (c) => {
      const { id } = c.req.valid("param");
      const { body, name, parentId, status, captchaToken } = c.req.valid("json");
      const target = status === undefined ? undefined : await findPublicStatus(status);
      if (status !== undefined) {
        const mover = c.get("user");
        if (!mover || mover.suspended || !hasPermission(mover.permissions, "change_post_status")) {
          return c.json({ error: "You need the Change post status permission." }, 403);
        }
        if (!target) return c.json({ error: "Unknown workflow status" }, 400);
      }
      const captchaFailure = await checkCaptcha(c, "comments", captchaToken);
      if (captchaFailure) return captchaFailure;
      if (!(await postExists.get(id))) return c.json({ error: "Not found" }, 404);
      const lock = await commentLock(id);
      const reopening = lock === "closed" && target && target.category !== "closed";
      if (lock && !reopening && !hasPermission(c.get("user")?.permissions, "manage_posts")) {
        return c.json({ error: "Comments on this suggestion are locked." }, 403);
      }

      let replyTo: number | null = null;
      if (parentId) {
        const parent = await findComment.get(parentId);
        if (!parent || parent.post_id !== id) {
          return c.json({ error: "That comment is not on this suggestion." }, 400);
        }
        replyTo = parent.id;
      }

      const team = c.get("user");
      const identity = c.get("identity");
      if (team?.suspended) return c.json({ error: "Your account has been suspended." }, 403);
      if (!team && !identity && !(await guestsAllowed())) {
        return c.json({ error: "Sign in to comment" }, 403);
      }
      const author = team?.name ?? identity?.name ?? name;
      if (!author) return c.json({ error: "Enter your name." }, 400);
      const clean = sanitizeHtml(body);
      if (isEmptyHtml(clean)) {
        return c.json({ error: "Write something in the comment first." }, 400);
      }

      const flagged = await checkAutomod(c, "comments", [clean, author]);
      if (flagged?.action === "block") return automodRefusal(c);

      const cooldown = await cooldownFor(c, "comment");
      const mode = status === undefined ? "off" : await assignmentMode();
      const result = await db.transaction(async () => {
        const added = await addComment(
          id,
          replyTo,
          author,
          clean,
          Boolean(team?.staff),
          team?.id ?? null,
          team?.avatarUrl ?? null,
          team?.staff ? team.roles : [],
          cooldown,
          Boolean(team?.bot),
          status !== undefined,
        );
        if (!added.row || status === undefined) return { added, previous: null, notified: false };
        const current = added.status;
        if (current === undefined || current === status) {
          return { added, previous: null, notified: false };
        }
        await applyUpdate(id, { status });
        const notified = await moveStatus(c, id, status, {
          mode,
          assigning: false,
          path: `/post/${id}#comment-${added.row.id}`,
        });
        await createStatusTask(c, id, status);
        return { added, previous: current, notified };
      });
      const { added, previous, notified } = result;
      if (added.wait > 0) return cooldownRefusal(c, "comment", added.wait);
      const row = added.row;
      if (!row) return c.json({ error: "Could not create comment" }, 500);
      if (flagged) await reportAutomod(id, row.id, flagged);
      await autoFollow(id, team?.id ?? null, "comment");
      const origin = publicOrigin(c);
      if (previous !== null) {
        const moved = await getPost.get({
          ...viewerParams({ ...viewerOf(c), staff: true }),
          id,
          voter: c.get("visitorId"),
          user: team?.id ?? null,
        });
        if (moved) announceStatusMove(c, moved, previous, true);
      }
      const meta = await findPostMeta.get(id);
      if (meta) {
        if (previous === null)
          void notifyComment(
            origin,
            {
              id,
              title: meta.title,
              body: meta.body,
              authorName: meta.author_name,
              authorAvatar: meta.author_avatar || null,
              authorKind: meta.author_kind === "bot" ? "bot" : undefined,
              boardName: meta.board_name,
              status: meta.status,
              voteCount: meta.vote_count,
            },
            serializeComment(row),
          );
        void emitWebhook("comment.created", {
          id: row.id,
          postId: id,
          postTitle: meta.title,
          authorName: author,
          isTeam: Boolean(team?.staff),
          body: stripHtml(clean),
          url: `${origin}/post/${id}#comment-${row.id}`,
        });
        void notifyMentions({
          html: clean,
          origin,
          path: `/post/${id}`,
          commentId: row.id,
          title: meta.title,
          authorName: author,
          authorId: team?.id ?? null,
          authorStaff: Boolean(team?.staff),
        }).then(() =>
          team && (team.staff || previous !== null) && !notified
            ? notifyStaffComment({
                postId: id,
                commentId: row.id,
                html: clean,
                title: meta.title,
                authorId: team.id,
                authorName: author,
                authorAvatar: team.avatarUrl,
                origin,
              })
            : undefined,
        );
      }
      return c.json(serializeComment(row), 201);
    },
  )

  .delete("/:id/comments/:commentId", vValidator("param", commentParam), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
    if (!hasPermission(user.permissions, "delete_posts"))
      return c.json({ error: "Forbidden" }, 403);
    const { id, commentId } = c.req.valid("param");
    const row = await findComment.get(commentId);
    if (!row || row.post_id !== id) return c.json({ error: "Not found" }, 404);
    const stale = await optionalStepUpError(c, "delete_comment");
    if (stale) return stale;
    await removeComment(id, commentId);
    return c.json({ ok: true });
  })

  .patch(
    "/:id/comments/:commentId",
    requireUser,
    rateLimit(20, 60),
    vValidator("param", commentParam),
    vValidator("json", commentEdit),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const { id, commentId } = c.req.valid("param");
      const { body, captchaToken } = c.req.valid("json");
      const row = await findComment.get(commentId);
      if (!row || row.post_id !== id) return c.json({ error: "Not found" }, 404);
      const editor = hasPermission(user.permissions, "manage_posts");
      if (!editor && row.author_id !== user.id) {
        return c.json({ error: "You can only edit your own comments." }, 403);
      }
      if (!editor) {
        const captchaFailure = await checkCaptcha(c, "comments", captchaToken);
        if (captchaFailure) return captchaFailure;
      }
      const clean = sanitizeHtml(body);
      if (isEmptyHtml(clean)) {
        return c.json({ error: "Write something in the comment first." }, 400);
      }

      const flagged = await checkAutomod(c, "comments", [clean]);
      if (flagged?.action === "block") return automodRefusal(c);

      const edit = await editComment(commentId, clean, { id: user.id, name: user.name });
      if (edit && flagged) await reportAutomod(id, commentId, flagged);
      const updated = await getComment.get(commentId);
      if (!updated) return c.json({ error: "Not found" }, 404);
      const meta = edit ? await findPostMeta.get(id) : undefined;
      if (edit && meta) {
        const origin = publicOrigin(c);
        void emitWebhook("comment.updated", {
          id: commentId,
          postId: id,
          postTitle: meta.title,
          authorName: row.author_name,
          isTeam: updated.is_team === 1,
          body: stripHtml(clean),
          editedBy: user.name,
          url: `${origin}/post/${id}#comment-${commentId}`,
        });
        void notifyMentions({
          html: clean,
          origin,
          path: `/post/${id}`,
          commentId,
          title: meta.title,
          authorName: user.name,
          authorId: user.id,
          authorStaff: user.staff,
          alreadyMentioned: edit.earlier,
        });
        if (row.author_id !== user.id) {
          await recordAudit(
            c,
            "post.comment_edited",
            `Edited a comment by ${row.author_name} on “${meta.title}”`,
          );
        }
      }
      return c.json(serializeComment(updated));
    },
  )

  .get("/:id/revisions", vValidator("param", idParam), async (c) => {
    const versions = await postVersions(c.req.valid("param").id);
    if (!versions) return c.json({ error: "Not found" }, 404);
    return c.json({ versions });
  })

  .get("/:id/comments/:commentId/revisions", vValidator("param", commentParam), async (c) => {
    const { id, commentId } = c.req.valid("param");
    const row = await findComment.get(commentId);
    if (!row || row.post_id !== id) return c.json({ error: "Not found" }, 404);
    const versions = await commentVersions(commentId);
    if (!versions) return c.json({ error: "Not found" }, 404);
    return c.json({ versions });
  })

  .delete(
    "/:id/revisions/:revisionId",
    requirePermission("manage_posts"),
    vValidator("param", revisionParam),
    async (c) => {
      const { id, revisionId } = c.req.valid("param");
      const meta = await findPostMeta.get(id);
      if (!meta || !(await deletePostRevision(id, revisionId))) {
        return c.json({ error: "Not found" }, 404);
      }
      await recordAudit(
        c,
        "post.revision_deleted",
        `Deleted an earlier version of post “${meta.title}”`,
      );
      return c.json({ ok: true });
    },
  )

  .delete(
    "/:id/comments/:commentId/revisions/:revisionId",
    requirePermission("manage_posts"),
    vValidator("param", commentRevisionParam),
    async (c) => {
      const { id, commentId, revisionId } = c.req.valid("param");
      const meta = await findPostMeta.get(id);
      if (!meta || !(await deleteCommentRevision(id, commentId, revisionId))) {
        return c.json({ error: "Not found" }, 404);
      }
      await recordAudit(
        c,
        "post.revision_deleted",
        `Deleted an earlier version of a comment on “${meta.title}”`,
      );
      return c.json({ ok: true });
    },
  )

  .patch(
    "/:id",
    requireUser,
    vValidator("param", idParam),
    vValidator("json", updatePost),
    async (c) => {
      const { id } = c.req.valid("param");
      const { captchaToken, ...patch } = c.req.valid("json");
      const user = c.get("user");
      const permissions = user?.permissions ?? [];
      const editor = hasPermission(permissions, "manage_posts");
      if (user && !editor && ownContentOnly(patch)) {
        const own = await findEditable.get(id);
        if (!own) return c.json({ error: "Not found" }, 404);
        if (own.author_id !== user.id) {
          return c.json({ error: "You can only edit your own suggestions." }, 403);
        }
        if (own.archived_at !== null) {
          return c.json({ error: "Archived suggestions can’t be edited." }, 403);
        }
        if (!allowOwnPostEdit(`user:${user.id}`)) {
          c.header("Retry-After", "60");
          return c.json({ error: "Too many edits. Try again in a minute." }, 429);
        }
        const captchaFailure = await checkCaptcha(c, "posts", captchaToken);
        if (captchaFailure) return captchaFailure;
        const title = patch.title ?? own.title;
        const body = patch.body === undefined ? undefined : sanitizeHtml(patch.body);
        if (body !== undefined && body.length > LIMITS.body) {
          return c.json({ error: "The description is too long." }, 400);
        }
        const form = await loadBoardForm(own.board);
        if (form && !c.get("apiKeyId") && !user.staff) {
          const unmet = requirementProblem(
            form.requirements,
            title,
            form.form ? null : (body ?? own.body),
            form.template,
          );
          if (unmet) return c.json({ error: unmet }, 400);
        }
        const flagged = await checkAutomod(c, "posts", [title, body ?? own.body]);
        if (flagged?.action === "block") return automodRefusal(c);
        const before = await db.transaction(async () => {
          const changed = await recordPostEdit(
            id,
            { title: patch.title, body },
            { id: user.id, name: user.name },
          );
          if (changed) await applyUpdate(id, { title: patch.title, body });
          return changed;
        });
        const post = await getPost.get({
          ...viewerParams(viewerOf(c)),
          id,
          voter: c.get("visitorId"),
          user: user.id,
        });
        if (!post) return c.json({ error: "Not found" }, 404);
        if (before && flagged) await reportAutomod(id, null, flagged);
        if (before) await announcePostEdit(c, post, before);
        return c.json(serialize(post, viewerOf(c)));
      }
      if (!editor && !hasPermission(permissions, "change_post_status")) {
        return c.json({ error: "Forbidden" }, 403);
      }
      const denied = postPatchDenied(permissions, patch);
      if (denied) return c.json({ error: denied }, 403);
      if (!(await postExists.get(id))) return c.json({ error: "Not found" }, 404);

      if (patch.status && !(await findPublicStatus(patch.status))) {
        return c.json({ error: "Unknown workflow status" }, 400);
      }
      if (patch.privateStatus && !(await findPrivateStatus(patch.privateStatus))) {
        return c.json({ error: "Unknown private status" }, 400);
      }
      const mode = await assignmentMode();
      if (patch.assigneeId !== undefined && mode === "off") {
        return c.json({ error: "Assignment is turned off." }, 400);
      }
      if (patch.assigneeId) {
        const staff = await listAssignableStaff();
        if (!staff.some((person) => person.id === patch.assigneeId)) {
          return c.json({ error: "That person can’t be assigned." }, 400);
        }
      }

      const scoring = patch.impact !== undefined || patch.effort !== undefined;
      if (scoring && !(await triageEnabledFor(id))) {
        return c.json({ error: "Priority scoring is turned off for this board." }, 400);
      }

      let boardId: number | null = null;
      if (patch.board !== undefined) {
        const target = await boardBySlug.get(patch.board);
        if (!target) return c.json({ error: "Board not found" }, 404);
        boardId = target.id;
      }

      const tagIds = patch.tagIds === undefined ? undefined : [...new Set(patch.tagIds)];
      if (tagIds !== undefined) {
        if (tagIds.length > 8) return c.json({ error: "A suggestion can have up to 8 tags." }, 400);
        const badTag = await tagProblem(tagIds, boardId ?? (await boardOf.get(id))?.id ?? 0, id);
        if (badTag) return c.json({ error: badTag }, 400);
      }

      const actor = c.get("user");
      const body = patch.body === undefined ? undefined : sanitizeHtml(patch.body);
      const previous = await db.transaction(async () => {
        const status = await findPostStatus.get(id);
        if (!status) return undefined;

        if (boardId !== null) await setBoard.run(boardId, id);
        const edited = await recordPostEdit(
          id,
          { title: patch.title, body },
          { id: actor?.id ?? null, name: actor?.name ?? "Team" },
        );
        await applyUpdate(id, {
          status: patch.status,
          title: patch.title,
          body,
          impact: patch.impact,
          effort: patch.effort,
        });
        if (patch.privateStatus !== undefined) await setPrivateStatus.run(patch.privateStatus, id);
        if (patch.status && patch.status !== status.status) {
          await moveStatus(c, id, patch.status, {
            mode,
            assigning: patch.assigneeId !== undefined,
          });
        }
        if (mode !== "off" && patch.assigneeId !== undefined) {
          await setAssignee.run(patch.assigneeId, id);
        }
        if (patch.status && patch.status !== status.status) {
          await createStatusTask(c, id, patch.status);
        }
        if (tagIds !== undefined) {
          await clearPostTags.run(id);
          for (const tagId of tagIds) await insertPostTag.run(id, tagId);
        }
        return { status: status.status, edited };
      });
      if (!previous) return c.json({ error: "Not found" }, 404);
      if (tagIds?.length) await runAutoReplies(id, publicOrigin(c));

      const post = await getPost.get({
        ...viewerParams({ ...viewerOf(c), staff: true }),
        id,
        voter: c.get("visitorId"),
        user: c.get("user")?.id ?? null,
      });
      if (!post) return c.json({ error: "Not found" }, 404);
      if (previous.edited) await announcePostEdit(c, post, previous.edited);
      if (patch.status && patch.status !== previous.status) {
        announceStatusMove(c, post, previous.status);
      }
      return c.json(serialize(post, viewerOf(c)));
    },
  )

  .delete(
    "/:id",
    requirePermission("delete_posts"),
    vValidator("param", idParam),
    vValidator(
      "query",
      v.object({
        reason: v.optional(
          v.pipe(
            v.string(),
            v.transform((value) => value.replaceAll("\0", "").trim()),
            v.maxLength(MESSAGE_LIMITS.reason),
          ),
        ),
      }),
    ),
    async (c) => {
      const { id } = c.req.valid("param");
      const { reason } = c.req.valid("query");
      const stale = await optionalStepUpError(c, "delete_post");
      if (stale) return stale;
      const meta = await findPostMeta.get(id);
      const author = (await findPostAuthor.get(id))?.author_id ?? null;
      await removePost.run(id);
      if (!meta) return c.json({ ok: true });
      await recordAudit(c, "post.deleted", `Deleted post “${meta.title}”`);
      const user = c.get("user");
      if (reason && author && author !== user?.id) {
        await sendMessage({
          userId: author,
          sender: { id: user?.id ?? null, name: user?.name ?? "The team", avatar: user?.avatarUrl },
          kind: "removal",
          subject: `Your suggestion “${meta.title.slice(0, 80)}” was removed`,
          body: reason,
          post: { id, title: meta.title },
        });
      }
      return c.json({ ok: true, messaged: Boolean(reason && author && author !== user?.id) });
    },
  );
