import { ImapFlow } from "imapflow";
import { hybridIntegrations, nodeHybridTls } from "./transport";

export const IMAP_SECURITY = ["tls", "starttls", "none"] as const;
export type ImapSecurity = (typeof IMAP_SECURITY)[number];

export interface ImapOptions {
  host: string;
  port: number;
  security: ImapSecurity;
  user: string;
  pass: string;
  timeoutMs?: number;
}

export class ImapError extends Error {}

const MAX_LITERAL = 4 * 1024 * 1024;

export function isLoopbackHost(host: string): boolean {
  const value = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return value === "localhost" || value === "::1" || /^127\.\d+\.\d+\.\d+$/.test(value);
}

export function checkImapSecurity(host: string, security: ImapSecurity) {
  if (hybridIntegrations && security === "none") {
    throw new ImapError("Hybrid-only integrations require an encrypted IMAP connection");
  }
  if (security === "none" && !isLoopbackHost(host)) {
    throw new ImapError("Unencrypted IMAP is only allowed for a server on this machine");
  }
}

function tlsOptions() {
  return hybridIntegrations ? { ...nodeHybridTls } : { rejectUnauthorized: true };
}

function clean(text: string): string {
  return text.replace(/[\u0000-\u001f]+/g, " ").slice(0, 200);
}

export function imapError(error: unknown): Error {
  if (error instanceof ImapError) return error;
  if (!(error instanceof Error)) return new ImapError(clean(String(error)));
  const details = error as Error & {
    code?: string;
    responseText?: string;
    serverResponseCode?: string;
    authenticationFailed?: boolean;
  };
  if (details.authenticationFailed) {
    const code = details.serverResponseCode ? `[${details.serverResponseCode}] ` : "";
    const text = details.responseText || "invalid credentials";
    return new ImapError(`The mail server refused the sign-in: ${clean(`${code}${text}`)}`);
  }
  if (details.responseText) {
    return new ImapError(`The mail server refused the command: ${clean(details.responseText)}`);
  }
  if (details.code && /TIMEOUT/.test(details.code)) {
    return new ImapError("The mail server took too long to respond");
  }
  return error;
}

export async function openImap(options: ImapOptions): Promise<ImapFlow> {
  checkImapSecurity(options.host, options.security);
  const timeout = options.timeoutMs ?? 30_000;
  const client = new ImapFlow({
    host: options.host,
    port: options.port,
    secure: options.security === "tls",
    doSTARTTLS: options.security === "starttls",
    tls: tlsOptions(),
    auth: { user: options.user, pass: options.pass },
    logger: false,
    clientInfo: { name: "UserCue" },
    disableAutoIdle: true,
    connectionTimeout: timeout,
    greetingTimeout: timeout,
    socketTimeout: timeout,
    maxLiteralSize: MAX_LITERAL,
  });
  client.on("error", () => undefined);
  try {
    await client.connect();
    return client;
  } catch (error) {
    client.close();
    throw imapError(error);
  }
}

export async function closeImap(client: ImapFlow | null) {
  if (!client) return;
  if (client.usable) {
    // A cleared timer, not Bun.sleep, so a finished logout does not keep the process alive.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        client.logout(),
        new Promise((resolve) => {
          timer = setTimeout(resolve, 2000);
        }),
      ]);
    } catch {
    } finally {
      clearTimeout(timer);
    }
  }
  client.close();
}
