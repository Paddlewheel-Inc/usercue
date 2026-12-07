import nodemailer from "nodemailer";
import { env } from "./env";
import { isLoopbackHost } from "./imap";
import { decryptSecret } from "./secret";
import { hybridIntegrations, nodeHybridTls } from "./transport";
import { getWorkspace, type WorkspaceRow } from "./workspace";

// Well inside the five-minute lease on a queued delivery, so a claimed email has been sent or
// cancelled before another worker can claim it again.
const SEND_TIMEOUT_MS = 60_000;

export interface SmtpCredentials {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  secure: boolean;
}

// Which password signs in to SMTP. A password saved in Settings is cleared when the server or
// username changes, so it always belongs to the current ones. SMTP_PASS is only sent to the
// server and username it was set with, which still holds after Settings saves those same values.
export function smtpPasswordSource(workspace: WorkspaceRow): "saved" | "env" | null {
  if (workspace.smtp_pass_cipher) return "saved";
  if (!env.smtpPass) return null;
  if (!workspace.smtp_host) return "env";
  const sameHost = workspace.smtp_host.trim().toLowerCase() === env.smtpHost.trim().toLowerCase();
  return sameHost && workspace.smtp_user.trim() === env.smtpUser.trim() ? "env" : null;
}

export async function smtpCredentials(): Promise<SmtpCredentials | null> {
  const workspace = await getWorkspace();
  const host = (workspace.smtp_host || env.smtpHost).trim();
  const from = (workspace.smtp_from || env.smtpFrom).trim();
  if (!host || !from) return null;

  const source = smtpPasswordSource(workspace);
  return {
    host,
    port: workspace.smtp_host ? workspace.smtp_port : env.smtpPort,
    user: workspace.smtp_host ? workspace.smtp_user : env.smtpUser,
    pass:
      source === "saved"
        ? decryptSecret(workspace.smtp_pass_cipher)
        : source === "env"
          ? env.smtpPass
          : "",
    from,
    secure: workspace.smtp_host ? workspace.smtp_secure === 1 : env.smtpSecure,
  };
}

export async function smtpConfigured(): Promise<boolean> {
  return (await smtpCredentials()) !== null;
}

export async function smtpEnabled(): Promise<boolean> {
  return (await smtpConfigured()) && (await getWorkspace()).smtp_enabled === 1;
}

export async function sendSmtpEmail(input: {
  to: string;
  subject: string;
  html: string;
  headers?: Record<string, string>;
}): Promise<{ sent: boolean; error?: string }> {
  const credentials = await smtpCredentials();
  if (!credentials) return { sent: false, error: "SMTP email is not configured" };

  const deadline = AbortSignal.timeout(SEND_TIMEOUT_MS);
  // never send a login in clear text because a server, or someone in between, left out STARTTLS
  const signsIn = Boolean(credentials.user || credentials.pass);
  try {
    const transporter = nodemailer.createTransport({
      host: credentials.host,
      port: credentials.port,
      secure: credentials.secure,
      requireTLS: signsIn && !credentials.secure && !isLoopbackHost(credentials.host),
      ...(hybridIntegrations && { requireTLS: true, tls: nodeHybridTls }),
      disableFileAccess: true,
      disableUrlAccess: true,
      auth:
        credentials.user || credentials.pass
          ? { user: credentials.user, pass: credentials.pass }
          : undefined,
    });
    await transporter.sendMail({
      from: credentials.from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      headers: input.headers,
      signal: deadline,
    });
    return { sent: true };
  } catch (error) {
    if (deadline.aborted) return { sent: false, error: "The mail server took too long to respond" };
    const message = error instanceof Error ? error.message : "Could not send the email";
    return { sent: false, error: message };
  }
}
