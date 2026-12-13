import {
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  type ReportReason,
  stripHtml,
} from "@usercue/shared";
import { db } from "./db";
import { addNotification } from "./inbox";
import { clip, publicName } from "./text";
import { userStaffSql } from "./visibility";

export interface ReportTarget {
  postId: number;
  commentId: number | null;
}

export interface NewReport extends ReportTarget {
  reporterKey: string;
  reporterId: number | null;
  reporterName: string;
  reason: ReportReason;
  details: string;
}

interface TargetRow {
  post_id: number;
  title: string;
  author_id: number | null;
}

const findPostTarget = db.query<TargetRow>(
  "SELECT id AS post_id, title, author_id FROM posts WHERE id = ?",
);
const findCommentTarget = db.query<TargetRow>(
  `SELECT c.post_id, p.title, c.author_id
   FROM comments c JOIN posts p ON p.id = c.post_id
   WHERE c.id = ? AND c.post_id = ?`,
);
const insertReport = db.query<{ id: number }>(
  `INSERT INTO reports (post_id, comment_id, reporter_key, reporter_id, reporter_name, reason, details)
   VALUES (?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT DO NOTHING
   RETURNING id`,
);
const countOpenForTarget = db.query<{ n: number }>(
  `SELECT COUNT(*)::int AS n FROM reports
   WHERE post_id = ? AND comment_id IS NOT DISTINCT FROM ?::int AND status = 'open'`,
);
const reportNotify = db.query<{ report_notify: number }>(
  "SELECT report_notify FROM workspace WHERE id = 1",
);
const listModerators = db.query<{ id: number }>(
  `SELECT DISTINCT u.id
   FROM users u
   JOIN user_roles ur ON ur.user_id = u.id
   JOIN roles r ON r.id = ur.role_id
   WHERE u.suspended = 0 AND u.kind = 'person' AND r.permissions::jsonb @> '["manage_posts"]'::jsonb
     AND ${userStaffSql("u.id")}
   ORDER BY u.id
   LIMIT 50`,
);

export type CreateResult =
  | { kind: "created"; id: number }
  | { kind: "missing" }
  | { kind: "own" }
  | { kind: "duplicate" };

export async function findTarget(target: ReportTarget): Promise<TargetRow | undefined> {
  return target.commentId
    ? findCommentTarget.get(target.commentId, target.postId)
    : findPostTarget.get(target.postId);
}

export async function createReport(report: NewReport): Promise<CreateResult> {
  const target = await findTarget(report);
  if (!target) return { kind: "missing" };
  if (report.reporterId !== null && target.author_id === report.reporterId) return { kind: "own" };
  const row = await insertReport.get(
    report.postId,
    report.commentId,
    report.reporterKey,
    report.reporterId,
    clip(report.reporterName, 60),
    report.reason,
    clip(report.details, 500),
  );
  if (!row) return { kind: "duplicate" };
  void alertModerators(report, target.title).catch((error) =>
    console.error("report alert failed", error instanceof Error ? error.message : error),
  );
  return { kind: "created", id: row.id };
}

async function alertModerators(report: NewReport, title: string) {
  if ((await reportNotify.get())?.report_notify !== 1) return;
  const open = (await countOpenForTarget.get(report.postId, report.commentId))?.n ?? 0;
  if (open !== 1) return;
  const moderators = await listModerators.all();
  for (const moderator of moderators) {
    await addNotification({
      userId: moderator.id,
      kind: "report",
      actorName: "Someone",
      title,
      excerpt: `${report.commentId ? "Comment" : "Suggestion"} reported: ${REPORT_REASON_LABELS[report.reason]}`,
      path: "/admin/reports",
    });
  }
}

interface ReportGroupRow {
  post_id: number;
  comment_id: number | null;
  count: number;
  last_at: number;
  entries: unknown;
  post_title: string;
  post_body: string;
  post_author_name: string;
  post_author_id: number | null;
  comment_body: string | null;
  comment_author_name: string | null;
  comment_author_id: number | null;
  author_suspended: number | null;
}

const listOpenGroups = db.query<ReportGroupRow>(
  `SELECT r.post_id, r.comment_id,
          COUNT(*)::int AS count,
          MAX(r.created_at) AS last_at,
          jsonb_agg(
            jsonb_build_object(
              'id', r.id,
              'reason', r.reason,
              'details', r.details,
              'reporterName', r.reporter_name,
              'createdAt', r.created_at
            ) ORDER BY r.created_at DESC, r.id DESC
          ) AS entries,
          p.title AS post_title, p.body AS post_body,
          p.author_name AS post_author_name, p.author_id AS post_author_id,
          c.body AS comment_body, c.author_name AS comment_author_name,
          c.author_id AS comment_author_id,
          au.suspended AS author_suspended
   FROM reports r
   JOIN posts p ON p.id = r.post_id
   LEFT JOIN comments c ON c.id = r.comment_id
   LEFT JOIN users au ON au.id = CASE WHEN r.comment_id IS NULL THEN p.author_id ELSE c.author_id END
   WHERE r.status = 'open'
   GROUP BY r.post_id, r.comment_id, p.id, c.id, au.id
   ORDER BY COUNT(*) DESC, MAX(r.created_at) DESC, MAX(r.id) DESC
   LIMIT 100`,
);
const countOpenGroups = db.query<{ n: number }>(
  `SELECT COUNT(*)::int AS n
   FROM (SELECT DISTINCT post_id, comment_id FROM reports WHERE status = 'open') AS targets`,
);
const resolveTarget = db.query(
  `UPDATE reports
   SET status = ?, resolved_by = ?, resolved_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE post_id = ? AND comment_id IS NOT DISTINCT FROM ?::int AND status = 'open'`,
);

interface EntryJson {
  id: number;
  reason: string;
  details: string;
  reporterName: string;
  createdAt: number;
}

function readEntries(value: unknown): EntryJson[] {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return Array.isArray(raw) ? (raw as EntryJson[]) : [];
}

function reasonOf(value: string): ReportReason {
  return REPORT_REASONS.find((reason) => reason === value) ?? "other";
}

export async function listOpenReports() {
  const rows = await listOpenGroups.all();
  return rows.map((row) => {
    const entries = readEntries(row.entries);
    const reasons = REPORT_REASONS.map((reason) => ({
      reason,
      count: entries.filter((entry) => reasonOf(entry.reason) === reason).length,
    })).filter((item) => item.count > 0);
    const comment = row.comment_id !== null;
    const body = comment ? (row.comment_body ?? "") : row.post_body;
    const authorId = comment ? row.comment_author_id : row.post_author_id;
    return {
      postId: row.post_id,
      commentId: row.comment_id,
      kind: comment ? ("comment" as const) : ("post" as const),
      title: row.post_title,
      excerpt: clip(stripHtml(body), 400),
      authorName: comment ? (row.comment_author_name ?? "") : row.post_author_name,
      authorId,
      authorSuspended: row.author_suspended === 1,
      count: row.count,
      lastAt: Number(row.last_at),
      reasons,
      entries: entries.slice(0, 10).map((entry) => ({
        id: Number(entry.id),
        reason: reasonOf(entry.reason),
        details: entry.details,
        reporterName: entry.reporterName ? publicName(entry.reporterName) : "Guest",
        createdAt: Number(entry.createdAt),
      })),
    };
  });
}

export async function countOpenReports(): Promise<number> {
  return (await countOpenGroups.get())?.n ?? 0;
}

export async function resolveReports(
  target: ReportTarget,
  status: "dismissed" | "actioned",
  actorId: number | null,
): Promise<number> {
  const result = await resolveTarget.run(status, actorId, target.postId, target.commentId);
  return result.changes;
}
