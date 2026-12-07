import { db } from "./db";
import { parseSender } from "./mailparse";

export const ALLOWED_ADDRESS_MAX = 50;
const ENTRY = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+(@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)?$/;

export function normalizeAllowEntry(value: string): string | null {
  const entry = value.trim().toLowerCase();
  if (!entry || entry.length > 254 || !ENTRY.test(entry)) return null;
  return entry;
}

function addressForms(recipient: string): string[] {
  const email = (parseSender(recipient)?.email ?? recipient.trim()).toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1) return [];
  const local = email.slice(0, at);
  const domain = email.slice(at);
  const base = local.split("+")[0] ?? local;
  return [...new Set([email, `${base}${domain}`, local, base])];
}

export function recipientAllowed(recipients: string[], allowList: string[]): boolean {
  if (allowList.length === 0) return true;
  const allowed = new Set(allowList);
  return recipients.some((recipient) => addressForms(recipient).some((form) => allowed.has(form)));
}

const readList = db.query<{ allowed_addresses: string }>(
  "SELECT allowed_addresses FROM inbound_settings WHERE id = 1",
);
const ensureRow = db.query(
  "INSERT INTO inbound_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING",
);
const writeList = db.query("UPDATE inbound_settings SET allowed_addresses = ? WHERE id = 1");

export async function inboundAllowList(): Promise<string[]> {
  const row = await readList.get();
  try {
    const parsed = JSON.parse(row?.allowed_addresses ?? "[]");
    return Array.isArray(parsed)
      ? parsed.flatMap((item) => {
          const entry = typeof item === "string" ? normalizeAllowEntry(item) : null;
          return entry ? [entry] : [];
        })
      : [];
  } catch {
    return [];
  }
}

export async function saveInboundAllowList(entries: string[]) {
  const clean = [
    ...new Set(entries.map(normalizeAllowEntry).filter((e): e is string => Boolean(e))),
  ];
  await ensureRow.run();
  await writeList.run(JSON.stringify(clean.slice(0, ALLOWED_ADDRESS_MAX)));
}
