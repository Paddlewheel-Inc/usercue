import {
  isDateOnly,
  isOpenTask,
  type TaskPriority,
  type TaskStatus,
  WORK_LIMITS,
} from "@usercue/shared";
import * as v from "valibot";
import { db } from "./db";
import { addNotification } from "./inbox";
import type { SessionUser } from "./middleware";
import { userPermissionsSql } from "./roles";
import { clip } from "./text";

export const idNumber = v.pipe(v.number(), v.integer(), v.minValue(1));
export const idParam = v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1));
export const optionalId = v.optional(v.nullable(idNumber));
export const dateValue = v.union([
  v.literal(""),
  v.pipe(v.string(), v.check(isDateOnly, "Use a valid date")),
]);
export const optionalDate = v.optional(dateValue);

export interface TaskRow {
  id: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  health: string;
  blocked_reason: string;
  open_blockers: number;
  manager_id: number | null;
  parent_id: number | null;
  parent_title: string | null;
  subtask_total: number;
  subtask_done: number;
  creator_id: number | null;
  creator_name: string;
  due_date: string;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
  members: string;
  tags: string;
  manager_name: string | null;
  manager_avatar: string | null;
}

interface TagJson {
  id: number;
  name: string;
  color: string;
}

interface PersonJson {
  id: number;
  name: string;
  avatarUrl: string | null;
}

export const MEMBERS_JSON = (alias: string) => `(
  SELECT COALESCE(
    json_agg(
      json_build_object('id', mu.id, 'name', mu.name, 'avatarUrl', mu.avatar_url)
      ORDER BY tm.created_at, mu.id
    ),
    '[]'::json
  )::text
  FROM task_members tm
  JOIN users mu ON mu.id = tm.user_id
  WHERE tm.task_id = ${alias}.id
)`;

export function parseMembers(value: string): PersonJson[] {
  const people = JSON.parse(value || "[]") as PersonJson[];
  return people.map((person) => ({ ...person, avatarUrl: person.avatarUrl || null }));
}

export const TASK_SELECT = `
  SELECT t.id, t.title, t.description, t.status, t.priority, t.health,
         t.blocked_reason, t.manager_id, t.creator_id, t.creator_name, t.due_date,
         t.created_at, t.updated_at, t.completed_at,
         t.parent_id, pt.title AS parent_title,
         (SELECT COUNT(*) FROM tasks s
          WHERE s.parent_id = t.id AND s.status <> 'cancelled')::int AS subtask_total,
         (SELECT COUNT(*) FROM tasks s
          WHERE s.parent_id = t.id AND s.status = 'done')::int AS subtask_done,
         (SELECT COUNT(*) FROM task_blockers tb
          JOIN tasks b ON b.id = tb.blocker_id
          WHERE tb.task_id = t.id AND b.status NOT IN ('done', 'cancelled'))::int AS open_blockers,
         ${MEMBERS_JSON("t")} AS members,
         (SELECT COALESCE(
            json_agg(
              json_build_object('id', g.id, 'name', g.name, 'color', g.color)
              ORDER BY lower(g.name), g.id
            ),
            '[]'::json
          )::text
          FROM task_tags tt JOIN tags g ON g.id = tt.tag_id
          WHERE tt.task_id = t.id) AS tags,
         mg.name AS manager_name, mg.avatar_url AS manager_avatar
  FROM tasks t
  LEFT JOIN users mg ON mg.id = t.manager_id
  LEFT JOIN tasks pt ON pt.id = t.parent_id`;

export const TASK_SORT = `CASE WHEN t.status IN ('done', 'cancelled') THEN 1 ELSE 0 END,
           CASE WHEN t.due_date = '' THEN 1 ELSE 0 END,
           t.due_date,
           CASE t.priority
             WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4
           END,
           t.id DESC`;
export const TASK_ORDER = `
  ORDER BY ${TASK_SORT}`;

export function serializeTask(row: TaskRow, today: string) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status as TaskStatus,
    priority: row.priority as TaskPriority,
    health: row.health || null,
    blockedReason: row.blocked_reason,
    openBlockers: row.open_blockers,
    dueDate: row.due_date || null,
    overdue: Boolean(row.due_date) && row.due_date < today && isOpenTask(row.status),
    members: parseMembers(row.members),
    tags: JSON.parse(row.tags) as TagJson[],
    parentId: row.parent_id,
    parentTitle: row.parent_title,
    subtasks: { total: row.subtask_total, done: row.subtask_done },
    manager: row.manager_id
      ? {
          id: row.manager_id,
          name: row.manager_name ?? "Staff",
          avatarUrl: row.manager_avatar || null,
        }
      : null,
    creatorName: row.creator_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

const findStaff = db.query<{ id: number }>(
  `SELECT u.id
   FROM users u
   WHERE u.id = ? AND u.suspended = 0 AND u.kind = 'person' AND ${userPermissionsSql("u.id")} LIKE '%"dashboard"%'`,
);
const findPost = db.query<{ id: number; title: string }>(
  "SELECT id, title FROM posts WHERE id = ?",
);

export async function isAssignableStaff(id: number) {
  return Boolean(await findStaff.get(id));
}

export const postExists = async (id: number) => Boolean(await findPost.get(id));

export async function notifyUsers(
  recipients: (number | null)[],
  actor: SessionUser,
  notice: { kind: "task"; action: string; title: string; path: string },
) {
  const targets = [...new Set(recipients)].filter(
    (id): id is number => id !== null && id !== actor.id,
  );
  for (const userId of targets) {
    await addNotification({
      userId,
      kind: notice.kind,
      actorId: actor.id,
      actorName: actor.name,
      actorAvatar: actor.avatarUrl ?? "",
      title: clip(notice.title, 140),
      excerpt: notice.action,
      path: notice.path,
    });
  }
}

const lockPost = db.query<{ title: string; assignee_id: number | null }>(
  "SELECT title, assignee_id FROM posts WHERE id = ? FOR UPDATE",
);
const findLinkedTask = db.query<{ task_id: number }>(
  "SELECT task_id FROM task_posts WHERE post_id = ? LIMIT 1",
);
const insertPostTask = db.query<{ id: number }>(
  `INSERT INTO tasks (title, status, manager_id, creator_id, creator_name)
   VALUES (?, ?, ?, ?, ?) RETURNING id`,
);
const linkPostTask = db.query("INSERT INTO task_posts (task_id, post_id) VALUES (?, ?)");

export async function createPostTask(
  postId: number,
  status: "todo" | "in_progress",
  actor: SessionUser,
) {
  const post = await lockPost.get(postId);
  if (!post || (await findLinkedTask.get(postId))) return;
  const managerId =
    post.assignee_id && (await isAssignableStaff(post.assignee_id)) ? post.assignee_id : null;
  const title = clip(post.title, WORK_LIMITS.taskTitle);
  const task = await insertPostTask.get(title, status, managerId, actor.id, actor.name);
  if (!task) return;
  await linkPostTask.run(task.id, postId);
  await notifyUsers([managerId], actor, {
    kind: "task",
    action: "made you the manager of",
    title,
    path: `/admin/tasks/${task.id}`,
  });
}

export interface LinkedPostRow {
  id: number;
  title: string;
  status: string;
  vote_count: number;
  board_name: string;
}

export const serializeLinkedPost = (post: LinkedPostRow) => ({
  id: post.id,
  title: post.title,
  status: post.status,
  votes: post.vote_count,
  boardName: post.board_name,
});
