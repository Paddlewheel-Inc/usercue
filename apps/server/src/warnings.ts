import type { Context } from "hono";
import { db } from "./db";
import { emailEnabled, emailTimestamp, escapeHtml, plainSubject, sendEmail } from "./mail";
import type { AppEnv } from "./middleware";
import { publicOrigin } from "./oauth";
import { emailOrigin } from "./origin";
import { canViewPost, type Viewer } from "./visibility";
import { workspaceBranding } from "./workspace";

interface WarningRow {
  id: number;
  author_id: number | null;
  author_name: string;
  reason: string;
  post_id: number | null;
  post_title: string;
  created_at: number;
}

const listWarnings = db.query<WarningRow>(
  `SELECT id, author_id, author_name, reason, post_id, post_title, created_at
   FROM warnings WHERE user_id = ?
   ORDER BY created_at DESC, id DESC`,
);
const insertWarning = db.query<{ id: number }>(
  `INSERT INTO warnings (user_id, author_id, author_name, reason, post_id, post_title)
   VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
);
const removeWarning = db.query<{ id: number }>(
  "DELETE FROM warnings WHERE id = ? AND user_id = ? RETURNING id",
);
const countWarnings = db.query<{ user_id: number; n: number }>(
  "SELECT user_id, COUNT(*)::int AS n FROM warnings GROUP BY user_id",
);

export async function warningsOf(userId: number, viewer: Viewer) {
  const rows = await listWarnings.all(userId);
  return Promise.all(
    rows.map(async (row) => {
      const visible = row.post_id !== null && (await canViewPost(viewer, row.post_id));
      return {
        id: row.id,
        reason: row.reason,
        authorId: row.author_id,
        authorName: row.author_name,
        post:
          row.post_id === null
            ? row.post_title
              ? { id: null, title: row.post_title, exists: false }
              : null
            : visible
              ? { id: row.post_id, title: row.post_title, exists: true }
              : null,
        createdAt: row.created_at,
      };
    }),
  );
}

export async function addWarning(warning: {
  userId: number;
  author: { id: number | null; name: string };
  reason: string;
  post: { id: number; title: string } | null;
}) {
  return insertWarning.get(
    warning.userId,
    warning.author.id,
    warning.author.name,
    warning.reason,
    warning.post?.id ?? null,
    warning.post?.title ?? "",
  );
}

export async function deleteWarning(id: number, userId: number) {
  return Boolean(await removeWarning.get(id, userId));
}

export async function warningCounts() {
  return new Map((await countWarnings.all()).map((row) => [row.user_id, row.n]));
}

export async function sendWarningEmail(
  c: Context<AppEnv>,
  to: string | null,
  reason: string,
  now = new Date(),
) {
  if (!to || !(await emailEnabled())) return { sent: false };
  const site = plainSubject((await workspaceBranding()).name) || "UserCue";
  const origin = emailOrigin(publicOrigin(c));
  const link = origin ? escapeHtml(`${origin}/messages`) : "";
  const button = link
    ? `<p style="margin:0 0 24px">
    <a href="${link}" style="display:inline-block;background:#ff2b87;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:999px">
      Open your messages
    </a>
  </p>
  <p style="font-size:12px;line-height:1.5;color:#a1a1aa;margin:0;word-break:break-all">${link}</p>`
    : "";
  return sendEmail({
    to,
    subject: `You received a warning on ${site}`,
    html: `<div style="font-family:ui-sans-serif,system-ui,sans-serif;max-width:440px;margin:0 auto;padding:32px 8px;color:#18181b">
  <p style="font-size:16px;font-weight:600;margin:0 0 8px">You received a warning</p>
  <p style="font-size:14px;line-height:1.5;color:#52525b;margin:0 0 12px">
    The team that runs ${escapeHtml(site)} sent you a warning on ${emailTimestamp(now)}. They wrote:
  </p>
  <p style="font-size:14px;line-height:1.5;color:#18181b;margin:0 0 12px;padding:10px 14px;border-left:3px solid #f59e0b;background:#fffbeb;white-space:pre-line">${escapeHtml(reason)}</p>
  <p style="font-size:14px;line-height:1.5;color:#52525b;margin:0 0 20px">
    You can read it again on your Messages page.
  </p>
  ${button}
</div>`,
  });
}
