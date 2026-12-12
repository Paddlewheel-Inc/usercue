import type { ImapFlow } from "imapflow";
import { db } from "./db";
import {
  closeImap,
  IMAP_SECURITY,
  ImapError,
  type ImapSecurity,
  imapError,
  openImap,
} from "./imap";
import { ingest, noteInbound } from "./inbound";
import { type ParsedMessage, parseMessage } from "./mailparse";
import { maintenanceState } from "./maintenance";
import { decryptSecret, encryptSecret, hashSecret } from "./secret";

const MESSAGES_PER_POLL = 25;
const MAX_MESSAGE_BYTES = 1024 * 1024;

interface MailboxRow {
  imap_enabled: number;
  imap_host: string;
  imap_port: number;
  imap_security: string;
  imap_user: string;
  imap_pass_cipher: string;
  imap_folder: string;
  imap_interval: number;
  imap_last_at: number | null;
  imap_last_ok: number;
  imap_last_message: string;
}

export interface MailboxConfig {
  host: string;
  port: number;
  security: ImapSecurity;
  user: string;
  pass: string;
  folder: string;
}

const readMailbox = db.query<MailboxRow>(
  `SELECT imap_enabled, imap_host, imap_port, imap_security, imap_user, imap_pass_cipher,
          imap_folder, imap_interval, imap_last_at, imap_last_ok, imap_last_message
   FROM inbound_settings WHERE id = 1`,
);
const ensureRow = db.query(
  "INSERT INTO inbound_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING",
);
const claimPoll = db.query<{ imap_polled_at: number }>(
  `UPDATE inbound_settings SET imap_polled_at = $now
   WHERE id = 1 AND imap_enabled = 1 AND imap_polled_at <= $now - imap_interval * 60
   RETURNING imap_polled_at`,
);
const recordResult = db.query(
  `UPDATE inbound_settings SET imap_last_at = EXTRACT(EPOCH FROM NOW())::BIGINT,
     imap_last_ok = ?, imap_last_message = ? WHERE id = 1`,
);
const claimEmail = db.query<{ email_id: string }>(
  "INSERT INTO inbound_emails (email_id) VALUES (?) ON CONFLICT DO NOTHING RETURNING email_id",
);
const releaseEmail = db.query("DELETE FROM inbound_emails WHERE email_id = ?");

function security(value: string): ImapSecurity {
  return IMAP_SECURITY.find((item) => item === value) ?? "tls";
}

async function mailboxRow(): Promise<MailboxRow> {
  const row = await readMailbox.get();
  if (row) return row;
  await ensureRow.run();
  return (await readMailbox.get())!;
}

export async function mailboxSnapshot() {
  const row = await mailboxRow();
  return {
    enabled: row.imap_enabled === 1,
    host: row.imap_host,
    port: row.imap_port,
    security: security(row.imap_security),
    user: row.imap_user,
    passConfigured: Boolean(row.imap_pass_cipher),
    folder: row.imap_folder,
    interval: row.imap_interval,
    last: row.imap_last_at
      ? { at: row.imap_last_at, ok: row.imap_last_ok === 1, message: row.imap_last_message }
      : null,
  };
}

export interface MailboxPatch {
  enabled?: boolean;
  host?: string;
  port?: number;
  security?: ImapSecurity;
  user?: string;
  pass?: string;
  folder?: string;
  interval?: number;
}

const movesMailbox = (patch: MailboxPatch, row: { imap_host: string; imap_user: string }) =>
  (patch.host !== undefined && patch.host.trim() !== row.imap_host.trim()) ||
  (patch.user !== undefined && patch.user !== row.imap_user);

export async function saveMailbox(patch: MailboxPatch) {
  const row = await mailboxRow();
  const moved = movesMailbox(patch, row);
  const next = {
    enabled: patch.enabled === undefined ? row.imap_enabled : patch.enabled ? 1 : 0,
    host: patch.host ?? row.imap_host,
    port: patch.port ?? row.imap_port,
    security: patch.security ?? security(row.imap_security),
    user: patch.user ?? row.imap_user,
    pass: patch.pass ? encryptSecret(patch.pass) : moved ? "" : row.imap_pass_cipher,
    folder: patch.folder ?? row.imap_folder,
    interval: patch.interval ?? row.imap_interval,
  };
  await db
    .query(
      `UPDATE inbound_settings SET imap_enabled = $enabled, imap_host = $host, imap_port = $port,
         imap_security = $security, imap_user = $user, imap_pass_cipher = $pass,
         imap_folder = $folder, imap_interval = $interval, imap_polled_at = 0
       WHERE id = 1`,
    )
    .run(next);
}

export async function mailboxConfig(patch: MailboxPatch = {}): Promise<MailboxConfig> {
  const row = await mailboxRow();
  let pass = patch.pass ?? "";
  if (!pass && row.imap_pass_cipher && !movesMailbox(patch, row)) {
    try {
      pass = decryptSecret(row.imap_pass_cipher);
    } catch {
      throw new ImapError(
        "Could not read the saved IMAP password. Check that SECRET_KEY has not changed, then save the password again.",
      );
    }
  }
  return {
    host: (patch.host ?? row.imap_host).trim(),
    port: patch.port ?? row.imap_port,
    security: patch.security ?? security(row.imap_security),
    user: patch.user ?? row.imap_user,
    pass,
    folder: (patch.folder ?? row.imap_folder).trim() || "INBOX",
  };
}

async function openMailbox(config: MailboxConfig) {
  if (!config.host || !config.user || !config.pass) {
    throw new ImapError("Add the IMAP server, user name, and password first.");
  }
  const client = await openImap(config);
  try {
    const mailbox = await client.mailboxOpen(config.folder);
    return { client, uidValidity: String(mailbox.uidValidity ?? 0) };
  } catch (error) {
    await closeImap(client);
    throw imapError(error);
  }
}

async function searchUnseen(client: ImapFlow): Promise<number[]> {
  const found = await client.search({ seen: false }, { uid: true });
  if (!found) throw new ImapError("The mail server refused the search for unread messages");
  return [...found].sort((a, b) => a - b);
}

async function fetchMessage(client: ImapFlow, uid: number): Promise<Buffer | null> {
  const message = await client
    .fetchOne(String(uid), { source: { start: 0, maxLength: MAX_MESSAGE_BYTES } }, { uid: true })
    .catch((error) => {
      throw imapError(error);
    });
  return message ? (message.source ?? null) : null;
}

async function markSeen(client: ImapFlow, uid: number): Promise<void> {
  const stored = await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
  if (!stored) throw new ImapError("The mail server refused to mark a message as read");
}

export async function testMailbox(patch: MailboxPatch = {}) {
  const config = await mailboxConfig(patch);
  const { client } = await openMailbox(config);
  try {
    const unseen = await searchUnseen(client);
    return { unseen: unseen.length };
  } finally {
    await closeImap(client);
  }
}

function errorText(error: unknown): string {
  if (error instanceof ImapError) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  return `Could not reach the mail server: ${message}`.slice(0, 300);
}

type Imported = "created" | "ignored" | "unreadable" | "retry";

function noteFailure(what: string, error: unknown) {
  const reason = error instanceof Error ? error.message : String(error);
  noteInbound(false, `IMAP: ${what}: ${reason}`.slice(0, 300));
}

async function importMessage(raw: Buffer): Promise<Imported> {
  let message: ParsedMessage;
  try {
    message = await parseMessage(raw);
  } catch (error) {
    noteFailure("Skipped a message that could not be read", error);
    return "unreadable";
  }
  try {
    const outcome = await ingest(message);
    noteInbound(outcome.ok, outcome.message);
    return outcome.ok ? "created" : "ignored";
  } catch (error) {
    noteFailure("Left a message unread to try again on the next check", error);
    return "retry";
  }
}

export async function pollMailbox(): Promise<{ ok: boolean; message: string }> {
  let result = { ok: true, message: "No new messages." };
  let client: ImapFlow | null = null;
  try {
    const config = await mailboxConfig();
    const opened = await openMailbox(config);
    client = opened.client;
    const uids = (await searchUnseen(client)).slice(0, MESSAGES_PER_POLL);
    const scope = `${config.host}:${config.port}:${config.user}:${config.folder}:${opened.uidValidity}`;
    const counts: Record<Imported, number> = { created: 0, ignored: 0, unreadable: 0, retry: 0 };
    for (const uid of uids) {
      const id = `imap:${hashSecret(`${scope}:${uid}`).slice(0, 48)}`;
      if (!(await claimEmail.get(id))) {
        await markSeen(client, uid);
        continue;
      }
      let raw: Buffer | null;
      try {
        raw = await fetchMessage(client, uid);
      } catch (error) {
        await releaseEmail.run(id);
        throw error;
      }
      const imported = raw ? await importMessage(raw) : null;
      if (imported) counts[imported]++;
      if (imported === "retry") {
        await releaseEmail.run(id);
        continue;
      }
      await markSeen(client, uid);
    }
    if (uids.length) {
      const unreadable = counts.unreadable ? `, ${counts.unreadable} unreadable` : "";
      const retry = counts.retry ? `, ${counts.retry} left unread to try again` : "";
      result = {
        ok: true,
        message: `Read ${uids.length} new ${uids.length === 1 ? "message" : "messages"}: ${counts.created} created, ${counts.ignored} ignored${unreadable}${retry}.`,
      };
    }
  } catch (error) {
    result = { ok: false, message: errorText(error) };
    noteInbound(false, `IMAP: ${result.message}`);
  } finally {
    await closeImap(client);
  }
  await recordResult.run(result.ok ? 1 : 0, result.message);
  return result;
}

export async function runImapPoll(now = new Date()): Promise<void> {
  if ((await maintenanceState()).enabled) return;
  const seconds = Math.floor(now.getTime() / 1000);
  if (!(await claimPoll.get({ now: seconds }))) return;
  await pollMailbox();
}
