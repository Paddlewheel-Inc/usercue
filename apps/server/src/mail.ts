import { brandingHidden } from "./customize";
import { renderEmail, withWatermark } from "./emailTemplates";
import { env } from "./env";
import { emailKindEnabled } from "./mailpolicy";
import { decryptSecret } from "./secret";
import { withSenderName } from "./sender";
import { sendSmtpEmail, smtpEnabled } from "./smtp";
import { fetchIntegration } from "./transport";
import { EMAIL_KIND_LABELS, type UnsubscribeLinks } from "./unsubscribe";
import { getWorkspace, type WorkspaceRow, workspaceBranding } from "./workspace";

async function postboundFields(row?: WorkspaceRow): Promise<{ key: string; from: string }> {
  const workspace = row ?? (await getWorkspace());
  const key = workspace.postbound_key_cipher
    ? decryptSecret(workspace.postbound_key_cipher)
    : env.postboundApiKey;
  const from = workspace.postbound_from || env.postboundFrom;
  return { key, from };
}

export async function postboundCredentials(
  workspace?: WorkspaceRow,
): Promise<{ key: string; from: string } | null> {
  const fields = await postboundFields(workspace);
  return fields.key && fields.from ? fields : null;
}

export async function postboundConfigured(workspace?: WorkspaceRow): Promise<boolean> {
  return (await postboundCredentials(workspace)) !== null;
}

export async function postboundStatus(workspace?: WorkspaceRow): Promise<{
  key: boolean;
  from: boolean;
  ready: boolean;
}> {
  const { key, from } = await postboundFields(workspace);
  return { key: Boolean(key), from: Boolean(from), ready: Boolean(key && from) };
}

export async function postboundEnabled(row?: WorkspaceRow): Promise<boolean> {
  const workspace = row ?? (await getWorkspace());
  return (await postboundConfigured(workspace)) && workspace.postbound_enabled === 1;
}

export async function emailEnabled(workspace?: WorkspaceRow): Promise<boolean> {
  return (await postboundEnabled(workspace)) || (await smtpEnabled(workspace));
}

export interface EmailTestActivity {
  at: number;
  ok: boolean;
  message: string;
  to: string;
}

let lastEmailTest: EmailTestActivity | null = null;

export const emailTestActivity = () => lastEmailTest;

export function noteEmailTest(result: EmailTestActivity) {
  lastEmailTest = result;
  if (!result.ok) console.warn(`Test email: ${result.message}`);
}

export async function sendEmail(options: {
  to: string;
  subject: string;
  html: string;
  unsubscribe?: UnsubscribeLinks;
  senderName?: string;
}): Promise<{ sent: boolean; error?: string }> {
  const creds = await postboundCredentials();
  if (creds && (await getWorkspace()).postbound_enabled === 1) {
    const res = await fetchIntegration("https://api.postbound.app/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.key}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        from: withSenderName(creds.from, options.senderName ?? ""),
        to: options.to,
        subject: options.subject,
        html: options.html,
      }),
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      const error = body?.message ?? "Could not send the email";
      console.error(`Postbound refused an email with HTTP ${res.status}: ${error}`);
      return { sent: false, error };
    }
    return { sent: true };
  }

  if (await smtpEnabled()) {
    return sendSmtpEmail({
      to: options.to,
      subject: options.subject,
      html: options.html,
      senderName: options.senderName,
      headers: options.unsubscribe
        ? {
            "List-Unsubscribe": `<${options.unsubscribe.apiUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          }
        : undefined,
    });
  }

  return { sent: false, error: "Email is turned off" };
}

export async function sendInviteEmail(
  to: string,
  url: string,
): Promise<{ sent: boolean; error?: string }> {
  if (!(await emailKindEnabled("invite")))
    return { sent: false, error: "Invite email is turned off" };
  const site = plainSubject((await workspaceBranding()).name) || "team";
  const email = await renderEmail("invite", { site });
  const subject = email.customSubject
    ? email.subject
    : (await brandingHidden())
      ? `You're invited to the ${site} workspace`
      : "You're invited to a UserCue workspace";
  return sendEmail({
    to,
    subject,
    senderName: email.senderName,
    html: `<div style="font-family:ui-sans-serif,system-ui,sans-serif;max-width:440px;margin:0 auto;padding:32px 8px;color:#18181b">
  <p style="font-size:16px;font-weight:600;margin:0 0 8px">${email.heading}</p>
  <p style="font-size:14px;line-height:1.5;color:#52525b;margin:0 0 20px">${email.message}</p>
  <p style="margin:0 0 24px">
    <a href="${url}" style="display:inline-block;background:#ff2b87;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:999px">
      ${escapeHtml(email.button)}
    </a>
  </p>
  <p style="font-size:12px;line-height:1.5;color:#a1a1aa;margin:0;word-break:break-all">${withWatermark(url, email.watermark)}</p>
</div>`,
  });
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href;
  } catch {
    return null;
  }
}

export function plainSubject(value: string): string {
  return value
    .replace(/[\r\n\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 120);
}

export async function sendMentionEmail(options: {
  to: string;
  authorName: string;
  title: string;
  url: string;
  accountUrl: string;
  unsubscribe: UnsubscribeLinks;
}): Promise<{ sent: boolean; error?: string }> {
  const url = safeHttpUrl(options.url);
  if (!url) return { sent: false, error: "Invalid link" };
  const email = await renderEmail("mention", {
    site: (await workspaceBranding()).name,
    actor: plainSubject(options.authorName) || "Someone",
    post: plainSubject(options.title) || "a post",
  });
  return sendEmail({
    to: options.to,
    subject: email.subject,
    senderName: email.senderName,
    html: emailPage({
      heading: email.heading,
      intro: email.message,
      action: { label: email.button, url },
      footer: withWatermark(
        `<span style="word-break:break-all">${escapeHtml(url)}</span><br><br>${preferencesFooter(options.accountUrl, options.unsubscribe)}`,
        email.watermark,
      ),
    }),
    unsubscribe: options.unsubscribe,
  });
}

export interface DigestSection {
  heading: string;
  items: { title: string; url: string; note: string }[];
}

export function emailPage(options: {
  heading: string;
  intro: string;
  body?: string;
  action: { label: string; url: string };
  footer: string;
}): string {
  const url = escapeHtml(options.action.url);
  return `<div style="font-family:ui-sans-serif,system-ui,sans-serif;max-width:480px;margin:0 auto;padding:32px 8px;color:#18181b">
  <p style="font-size:16px;font-weight:600;margin:0 0 8px">${options.heading}</p>
  <p style="font-size:14px;line-height:1.5;color:#52525b;margin:0 0 20px">${options.intro}</p>
  ${options.body ?? ""}
  <p style="margin:0 0 24px">
    <a href="${url}" style="display:inline-block;background:#ff2b87;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:999px">
      ${escapeHtml(options.action.label)}
    </a>
  </p>
  <p style="font-size:12px;line-height:1.5;color:#a1a1aa;margin:0">${options.footer}</p>
</div>`;
}

export function preferencesFooter(accountUrl: string, unsubscribe: UnsubscribeLinks): string {
  const link = (href: string, label: string) =>
    `<a href="${escapeHtml(href)}" style="color:#a1a1aa;text-decoration:underline">${label}</a>`;
  const stop = safeHttpUrl(unsubscribe.pageUrl);
  const account = safeHttpUrl(accountUrl);
  const parts = [
    stop ? link(stop, `Unsubscribe from ${EMAIL_KIND_LABELS[unsubscribe.kind]}`) : null,
    account ? link(account, "Manage email preferences") : null,
  ].filter(Boolean);
  return parts.join(" &nbsp;·&nbsp; ");
}

export async function sendShippedEmail(options: {
  to: string;
  title: string;
  statusName: string;
  url: string;
  accountUrl: string;
  unsubscribe: UnsubscribeLinks;
}): Promise<{ sent: boolean; error?: string }> {
  const url = safeHttpUrl(options.url);
  if (!url) return { sent: false, error: "Invalid link" };
  const email = await renderEmail("shipped", {
    site: (await workspaceBranding()).name,
    post: plainSubject(options.title) || "your suggestion",
    status: plainSubject(options.statusName) || "Shipped",
  });
  return sendEmail({
    to: options.to,
    subject: email.subject,
    senderName: email.senderName,
    html: emailPage({
      heading: email.heading,
      intro: email.message,
      action: { label: email.button, url },
      footer: withWatermark(
        preferencesFooter(options.accountUrl, options.unsubscribe),
        email.watermark,
      ),
    }),
    unsubscribe: options.unsubscribe,
  });
}

export async function sendDigestEmail(options: {
  to: string;
  siteName: string;
  url: string;
  accountUrl: string;
  unsubscribe: UnsubscribeLinks;
  sections: DigestSection[];
  subject?: string;
  heading?: string;
  intro?: string;
  action?: string;
}): Promise<{ sent: boolean; error?: string }> {
  const url = safeHttpUrl(options.url);
  if (!url) return { sent: false, error: "Invalid link" };
  const site = plainSubject(options.siteName) || "UserCue";
  const body = options.sections
    .map((section) => {
      const items = section.items
        .map((item) => {
          const link = safeHttpUrl(item.url);
          const label = escapeHtml(item.title);
          const title = link
            ? `<a href="${escapeHtml(link)}" style="color:#18181b;font-weight:600;text-decoration:none">${label}</a>`
            : label;
          return `<li style="margin:0 0 8px;font-size:14px;line-height:1.4">${title}<br><span style="color:#71717a;font-size:12px">${escapeHtml(item.note)}</span></li>`;
        })
        .join("");
      return `<p style="font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:#71717a;margin:0 0 8px">${escapeHtml(section.heading)}</p>
  <ul style="margin:0 0 24px;padding-left:18px">${items}</ul>`;
    })
    .join("\n  ");
  return sendEmail({
    to: options.to,
    subject: options.subject ? plainSubject(options.subject) : `Your weekly ${site} digest`,
    html: emailPage({
      heading: escapeHtml(options.heading ?? `This week on ${site}`),
      intro: escapeHtml(options.intro ?? "Here is what changed since the last digest."),
      body,
      action: { label: options.action ?? "Open the workspace", url },
      footer: preferencesFooter(options.accountUrl, options.unsubscribe),
    }),
    unsubscribe: options.unsubscribe,
  });
}

export function emailTimestamp(date: Date) {
  const day = date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const time = date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
  return `${day} at ${time} UTC`;
}
