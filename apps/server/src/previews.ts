import { db } from "./db";
import { followAudienceSql, isFollowing } from "./followers";
import { KEEP_PER_USER } from "./inbox";
import {
  emailEnabled,
  emailPage,
  escapeHtml,
  plainSubject,
  preferencesFooter,
  safeHttpUrl,
  sendEmail,
} from "./mail";
import { sendNotice } from "./mailpolicy";
import { emailOrigin } from "./origin";
import { unsubscribeLinks } from "./unsubscribe";
import { hasVoted } from "./voting";
import { notifyVotersEnabled } from "./workspace";

export const PREVIEWS_PER_POST = 10;
export const INVITE_COOLDOWN_SECONDS = 60 * 60;
export const PREVIEW_LIMITS = { label: 80, url: 500 } as const;

export interface PreviewRow {
  id: number;
  post_id: number;
  label: string;
  url: string;
  public: number;
  created_at: number;
}

export function cleanPreviewUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || !url.hostname) return null;
  const href = url.href;
  return href.length > PREVIEW_LIMITS.url ? null : href;
}

export interface Viewer {
  staff: boolean;
  userId: number | null;
  visitorId: string;
}

const findAuthor = db.query<{ author_id: number | null }>(
  "SELECT author_id FROM posts WHERE id = ?",
);

export async function inAudience(postId: number, viewer: Viewer): Promise<boolean> {
  if (viewer.staff) return true;
  if (viewer.userId !== null) {
    if ((await findAuthor.get(postId))?.author_id === viewer.userId) return true;
    if (await isFollowing(postId, viewer.userId)) return true;
  }
  return hasVoted(postId, viewer.visitorId, viewer.userId);
}

export function visiblePreviews(rows: PreviewRow[], staff: boolean, audience: boolean) {
  return rows.filter((row) => staff || row.public === 1 || audience);
}

const lastInvite = db.query<{ created_at: number; recipients: number }>(
  `SELECT created_at, recipients FROM post_test_invites
   WHERE post_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
);

export async function latestInvite(postId: number) {
  const row = await lastInvite.get(postId);
  return row ? { at: Number(row.created_at), recipients: row.recipients } : null;
}

const findPost = db.query<{ title: string }>("SELECT title FROM posts WHERE id = ? FOR UPDATE");
const lockInvites = db.query("SELECT pg_advisory_xact_lock(hashtext('usercue:test-invite'), ?)");
const recordInvite = db.query(
  "INSERT INTO post_test_invites (post_id, actor_id, actor_name, recipients) VALUES (?, ?, ?, ?)",
);
const audience = `FROM users u WHERE ${followAudienceSql("$post::int")}`;
const insertNotices = db.query<{ user_id: number }>(
  `INSERT INTO notifications (user_id, kind, actor_name, actor_avatar, title, excerpt, path)
   SELECT u.id, 'testing', $actor, $avatar, $title, $excerpt, $path ${audience}
     AND ($skip::int IS NULL OR u.id <> $skip::int)
   RETURNING user_id`,
);
const pruneUser = db.query(
  `DELETE FROM notifications
   WHERE user_id = $user AND id NOT IN (
     SELECT id FROM notifications WHERE user_id = $user ORDER BY created_at DESC, id DESC LIMIT $keep::int
   )`,
);
const queueEmail = db.query(
  `INSERT INTO announcement_deliveries (user_id, post_id, body)
   SELECT u.id, $post::int, $body FROM users u
   WHERE u.id = ANY (SELECT value::int FROM jsonb_array_elements_text($ids::text::jsonb))
     AND u.email_updates = 1 AND u.email <> '' AND u.suspended = 0`,
);

export type InviteResult =
  | { kind: "sent"; notified: number; emailed: boolean }
  | { kind: "missing" }
  | { kind: "no_previews" }
  | { kind: "off" }
  | { kind: "cooldown"; retryAfter: number };

interface InviteBody {
  kind: "testing";
  origin: string;
  title: string;
  label: string;
  path: string;
}

export async function inviteTesters(options: {
  postId: number;
  actor: { id: number | null; name: string; avatar?: string | null };
  requestOrigin: string;
  previews: PreviewRow[];
}): Promise<InviteResult> {
  if (!options.previews.length) return { kind: "no_previews" };
  if (!(await notifyVotersEnabled())) return { kind: "off" };
  const origin = emailOrigin(options.requestOrigin);
  const sendEmails = Boolean(origin) && (await emailEnabled());
  return db.transaction(async (): Promise<InviteResult> => {
    await lockInvites.get(options.postId);
    const post = await findPost.get(options.postId);
    if (!post) return { kind: "missing" };
    const last = await lastInvite.get(options.postId);
    const now = Math.floor(Date.now() / 1000);
    if (last && now - Number(last.created_at) < INVITE_COOLDOWN_SECONDS) {
      return {
        kind: "cooldown",
        retryAfter: INVITE_COOLDOWN_SECONDS - (now - Number(last.created_at)),
      };
    }
    const label = options.previews.length === 1 ? (options.previews[0]?.label ?? "") : "";
    const path = `/post/${options.postId}`;
    const rows = await insertNotices.all({
      post: options.postId,
      actor: options.actor.name,
      avatar: options.actor.avatar ?? "",
      title: post.title,
      excerpt: label,
      path,
      skip: options.actor.id,
    });
    const ids = rows.map((row) => row.user_id);
    for (const id of ids) await pruneUser.run({ user: id, keep: KEEP_PER_USER });
    if (ids.length && sendEmails && origin) {
      const body: InviteBody = { kind: "testing", origin, title: post.title, label, path };
      await queueEmail.run({
        post: options.postId,
        body: JSON.stringify(body),
        ids: JSON.stringify(ids),
      });
    }
    await recordInvite.run(options.postId, options.actor.id, options.actor.name, ids.length);
    return { kind: "sent", notified: ids.length, emailed: sendEmails && ids.length > 0 };
  });
}

export function isTestInviteBody(body: string): boolean {
  try {
    return (JSON.parse(body) as { kind?: unknown }).kind === "testing";
  } catch {
    return false;
  }
}

const recipient = db.query<{ email: string }>(
  "SELECT email FROM users WHERE id = ? AND email_updates = 1 AND suspended = 0 AND email <> ''",
);

export async function deliverTestInvite(userId: number, body: string) {
  const person = await recipient.get(userId);
  if (!person || !(await notifyVotersEnabled()) || !(await emailEnabled())) return;
  const invite = JSON.parse(body) as InviteBody;
  const result = await sendNotice({
    kind: "testing",
    userId,
    item: {
      title: invite.title,
      url: `${invite.origin}${invite.path}`,
      note: "A preview is ready to try",
    },
    send: () => sendTestInviteEmail(person.email, userId, invite),
  });
  if (result.outcome === "failed") {
    throw new Error(result.error || "Email provider did not accept the message");
  }
}

export function testInviteSubject(title: string): string {
  return `Try it out: ${plainSubject(title) || "a suggestion"}`;
}

export async function sendTestInviteEmail(to: string, userId: number, invite: InviteBody) {
  const url = safeHttpUrl(`${invite.origin}${invite.path}`);
  if (!url) return { sent: false, error: "Invalid link" };
  const unsubscribe = unsubscribeLinks(invite.origin, userId, "updates");
  const title = escapeHtml(plainSubject(invite.title) || "a suggestion");
  return sendEmail({
    to,
    subject: testInviteSubject(invite.title),
    html: emailPage({
      heading: `A preview is ready: ${title}`,
      intro: `The team has a preview of <strong>${title}</strong>, a suggestion you follow. Try it and tell them if it solves your problem.`,
      action: { label: "Try the preview", url },
      footer: preferencesFooter(`${invite.origin}/account`, unsubscribe),
    }),
    unsubscribe,
  });
}
