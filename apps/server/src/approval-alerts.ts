import { db } from "./db";
import { addNotification } from "./inbox";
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
import { listOwners } from "./primary-owner";
import { unsubscribeLinks } from "./unsubscribe";

export const SECURITY_PATH = "/admin/settings/security";

export interface ApprovalAlert {
  summary: string;
  requestedBy: number | null;
  requestedByName: string;
}

const recipient = db.query<{ email: string }>(
  "SELECT email FROM users WHERE id = ? AND email_updates = 1 AND suspended = 0 AND email <> ''",
);
const countPending = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM approval_requests WHERE status = 'pending'",
);

export async function pendingApprovalCount(): Promise<number> {
  return (await countPending.get())?.n ?? 0;
}

export function approvalSubject(alert: ApprovalAlert): string {
  return `Approval needed: ${plainSubject(alert.summary) || "a staff change"}`;
}

export async function sendApprovalEmail(
  to: string,
  userId: number,
  origin: string,
  alert: ApprovalAlert,
) {
  const url = safeHttpUrl(`${origin}${SECURITY_PATH}`);
  if (!url) return { sent: false, error: "Invalid link" };
  const unsubscribe = unsubscribeLinks(origin, userId, "updates");
  const who = escapeHtml(plainSubject(alert.requestedByName) || "Someone");
  return sendEmail({
    to,
    subject: approvalSubject(alert),
    html: emailPage({
      heading: "A staff change needs your approval",
      intro: `${who} asked for this change. It waits until an owner approves or rejects it.`,
      body: `<p style="font-size:14px;line-height:1.5;color:#18181b;margin:0 0 20px;padding:12px 14px;border-radius:12px;background:#f4f4f5">${escapeHtml(alert.summary)}</p>`,
      action: { label: "Review in Settings", url },
      footer: preferencesFooter(`${origin}/account`, unsubscribe),
    }),
    unsubscribe,
  });
}

export async function alertOwners(alert: ApprovalAlert, requestOrigin: string) {
  const owners = (await listOwners()).filter((owner) => owner.id !== alert.requestedBy);
  for (const owner of owners) {
    await addNotification({
      userId: owner.id,
      kind: "approval",
      actorId: alert.requestedBy,
      actorName: alert.requestedByName,
      title: alert.summary,
      excerpt: "Waiting for an owner to approve",
      path: SECURITY_PATH,
    });
  }
  const origin = emailOrigin(requestOrigin);
  if (!origin || !owners.length || !(await emailEnabled())) return;
  for (const owner of owners) {
    const person = await recipient.get(owner.id);
    if (!person) continue;
    const result = await sendNotice({
      kind: "approval",
      userId: owner.id,
      item: { title: alert.summary, url: `${origin}${SECURITY_PATH}`, note: "Needs your approval" },
      send: () => sendApprovalEmail(person.email, owner.id, origin, alert),
    });
    if (result.outcome === "failed") {
      console.error("approval email failed", result.error);
    }
  }
}

export function notifyOwners(alert: ApprovalAlert, requestOrigin: string) {
  db.detached(() => {
    void alertOwners(alert, requestOrigin).catch((error) =>
      console.error("approval alert failed", error instanceof Error ? error.message : error),
    );
  });
}
