import { db } from "./db";
import { emailEnabled, sendDigestEmail } from "./mail";
import { unsubscribeLinks } from "./unsubscribe";
import { getWorkspace } from "./workspace";

export const EMAIL_KINDS = [
  "status",
  "shipped",
  "comment",
  "mention",
  "testing",
  "digest",
  "invite",
  "approval",
] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export const EMAIL_KIND_DETAILS: Record<EmailKind, { label: string; description: string }> = {
  status: {
    label: "Status changes",
    description: "A suggestion someone follows moves to a new status.",
  },
  shipped: { label: "Shipped", description: "A suggestion someone follows or voted for ships." },
  comment: { label: "Team replies", description: "The team comments on a followed suggestion." },
  mention: { label: "Mentions", description: "Someone is mentioned in a comment." },
  testing: {
    label: "Test invites",
    description: "The team asks followers and voters to try a preview.",
  },
  digest: { label: "Weekly digest", description: "The weekly summary for staff." },
  invite: { label: "Staff invites", description: "Invitations to join the workspace." },
  approval: {
    label: "Approval requests",
    description: "Owners hear about staff changes waiting for their approval.",
  },
};

interface PolicyRow {
  disabled_kinds: string;
  hourly_limit: number;
  daily_limit: number;
}

const readPolicy = db.query<PolicyRow>(
  "SELECT disabled_kinds, hourly_limit, daily_limit FROM email_policy WHERE id = 1",
);
const ensurePolicy = db.query(
  "INSERT INTO email_policy (id) VALUES (1) ON CONFLICT (id) DO NOTHING",
);
const writeKinds = db.query("UPDATE email_policy SET disabled_kinds = ? WHERE id = 1");

function parseKinds(value: string): EmailKind[] {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return EMAIL_KINDS.filter((kind) => parsed.includes(kind));
  } catch {
    return [];
  }
}

async function policyRow(): Promise<PolicyRow> {
  const row = await readPolicy.get();
  if (row) return row;
  await ensurePolicy.run();
  return (await readPolicy.get()) ?? { disabled_kinds: "[]", hourly_limit: 0, daily_limit: 0 };
}

export async function disabledKinds(): Promise<EmailKind[]> {
  return parseKinds((await policyRow()).disabled_kinds);
}

export async function emailKindEnabled(kind: EmailKind): Promise<boolean> {
  return !(await disabledKinds()).includes(kind);
}

export async function setEnabledKinds(enabled: Partial<Record<EmailKind, boolean>>) {
  const current = new Set(await disabledKinds());
  for (const kind of EMAIL_KINDS) {
    const value = enabled[kind];
    if (value === true) current.delete(kind);
    if (value === false) current.add(kind);
  }
  await ensurePolicy.run();
  await writeKinds.run(JSON.stringify(EMAIL_KINDS.filter((kind) => current.has(kind))));
}

export const EMAIL_LIMIT_MAX = 1_000_000;

const writeLimits = db.query(
  "UPDATE email_policy SET hourly_limit = ?, daily_limit = ? WHERE id = 1",
);

export async function setEmailLimits(limits: { hourly?: number; daily?: number }) {
  const row = await policyRow();
  await writeLimits.run(limits.hourly ?? row.hourly_limit, limits.daily ?? row.daily_limit);
}

const lockQuota = db.query("SELECT pg_advisory_xact_lock(hashtext('usercue:email-quota'))");
const countUsed = db.query<{ hour: number; day: number }>(
  `SELECT COUNT(*) FILTER (WHERE sent_at > NOW() - INTERVAL '1 hour')::int AS hour,
          COUNT(*)::int AS day
   FROM email_sends WHERE sent_at > NOW() - INTERVAL '1 day'`,
);
const insertSend = db.query<{ id: number }>("INSERT INTO email_sends DEFAULT VALUES RETURNING id");
const deleteSend = db.query("DELETE FROM email_sends WHERE id = ?");
const pruneSends = db.query("DELETE FROM email_sends WHERE sent_at < NOW() - INTERVAL '2 days'");
const countHeld = db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM held_emails");

function overLimit(row: PolicyRow, used: { hour: number; day: number }) {
  return (
    (row.hourly_limit > 0 && used.hour >= row.hourly_limit) ||
    (row.daily_limit > 0 && used.day >= row.daily_limit)
  );
}

export function reserveSlot(): Promise<number | null> {
  return db.transaction(async () => {
    await lockQuota.get();
    const row = await policyRow();
    if (row.hourly_limit > 0 || row.daily_limit > 0) {
      const used = (await countUsed.get()) ?? { hour: 0, day: 0 };
      if (overLimit(row, used)) return null;
    }
    return (await insertSend.get())?.id ?? null;
  });
}

export const releaseSlot = (slot: number) => deleteSend.run(slot);

export async function noteEmailSent() {
  await insertSend.get();
}

export async function pruneEmailSends() {
  await pruneSends.run();
}

export interface HeldItem {
  title: string;
  url: string;
  note: string;
}

export type SendOutcome = "sent" | "held" | "off" | "failed";

const holdItem = db.query(
  "INSERT INTO held_emails (user_id, kind, title, note, url) VALUES (?, ?, ?, ?, ?)",
);

export async function sendNotice(options: {
  kind: EmailKind;
  userId: number;
  item: HeldItem;
  send: () => Promise<{ sent: boolean; error?: string }>;
}): Promise<{ outcome: SendOutcome; error?: string }> {
  if (!(await emailKindEnabled(options.kind))) return { outcome: "off" };
  const slot = await reserveSlot();
  if (slot === null) {
    await holdItem.run(
      options.userId,
      options.kind,
      options.item.title.slice(0, 300),
      options.item.note.slice(0, 300),
      options.item.url,
    );
    return { outcome: "held" };
  }
  const result = await options.send().catch((error: unknown) => ({
    sent: false,
    error: error instanceof Error ? error.message : "Could not send",
  }));
  if (result.sent) return { outcome: "sent" };
  await deleteSend.run(slot);
  return { outcome: "failed", error: result.error };
}

const HELD_SECTIONS: { kind: EmailKind; heading: string }[] = [
  { kind: "status", heading: "Status changes" },
  { kind: "shipped", heading: "Shipped" },
  { kind: "comment", heading: "Team replies" },
  { kind: "mention", heading: "Mentions" },
  { kind: "testing", heading: "Test invites" },
  { kind: "approval", heading: "Approval requests" },
];
const ITEMS_PER_SUMMARY = 25;
const HELD_MAX_ATTEMPTS = 5;

const dueHolders = db.query<{ user_id: number }>(
  `SELECT user_id FROM held_emails GROUP BY user_id
   HAVING (MIN(created_at) <= NOW() - INTERVAL '1 hour' OR $flushAll::int = 1)
     AND MAX(available_at) <= NOW()
   ORDER BY MIN(created_at), user_id LIMIT 50`,
);
const claimHeld = db.query<{
  id: number;
  kind: string;
  title: string;
  note: string;
  url: string;
  created_at: Date;
  attempts: number;
}>(
  `DELETE FROM held_emails WHERE user_id = ?
   RETURNING id, kind, title, note, url, created_at, attempts`,
);
const restoreHeld = db.query(
  `INSERT INTO held_emails (user_id, kind, title, note, url, created_at, attempts, available_at)
   SELECT $user::int, item->>'kind', item->>'title', item->>'note', item->>'url',
          (item->>'created_at')::timestamptz, (item->>'attempts')::int + 1,
          NOW() + INTERVAL '1 hour'
   FROM jsonb_array_elements($items::text::jsonb) AS item`,
);
const dropHeld = db.query("DELETE FROM held_emails WHERE user_id = ?");
const findRecipient = db.query<{ email: string }>(
  "SELECT email FROM users WHERE id = ? AND email_updates = 1 AND suspended = 0 AND email <> ''",
);

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export async function flushHeldEmails(): Promise<void> {
  const row = await policyRow();
  const flushAll = row.hourly_limit === 0 && row.daily_limit === 0 ? 1 : 0;
  const holders = await dueHolders.all({ flushAll });
  if (!holders.length) return;
  const workspace = await getWorkspace();
  const enabled = await emailEnabled();
  const off = await disabledKinds();
  for (const holder of holders) {
    const person = await findRecipient.get(holder.user_id);
    if (!person || !enabled) {
      if (!person) await dropHeld.run(holder.user_id);
      continue;
    }
    const slot = await reserveSlot();
    if (slot === null) return;
    const claimed = await claimHeld.all(holder.user_id);
    const items = claimed
      .filter((item) => !off.includes(item.kind as EmailKind))
      .sort((a, b) => a.id - b.id);
    const first = items[0];
    let origin = "";
    try {
      origin = first ? new URL(first.url).origin : "";
    } catch {}
    if (!first || !origin) {
      await deleteSend.run(slot);
      continue;
    }
    const sections = HELD_SECTIONS.map(({ kind, heading }) => ({
      heading,
      items: items
        .filter((item) => item.kind === kind)
        .slice(0, ITEMS_PER_SUMMARY)
        .map((item) => ({ title: item.title, url: item.url, note: item.note })),
    })).filter((section) => section.items.length > 0);
    const site = workspace.site_name.trim() || "UserCue";
    const result = await sendDigestEmail({
      to: person.email,
      siteName: site,
      url: origin,
      accountUrl: `${origin}/account`,
      unsubscribe: unsubscribeLinks(origin, holder.user_id, "updates"),
      sections,
      subject: `${plural(items.length, "update", "updates")} from ${site}`,
      heading: `Updates from ${site}`,
      intro:
        "We held these back to stay under the workspace email limit. Here they are in one email.",
      action: "Open the workspace",
    }).catch((error: unknown) => ({
      sent: false,
      error: error instanceof Error ? error.message : "Could not send",
    }));
    if (!result.sent) {
      await deleteSend.run(slot);
      const retry = claimed.filter((item) => item.attempts + 1 < HELD_MAX_ATTEMPTS);
      await restoreHeld.run({ user: holder.user_id, items: JSON.stringify(retry) });
      const dropped = claimed.length - retry.length;
      console.error(
        dropped
          ? `Held email summary failed, gave up on ${dropped} after ${HELD_MAX_ATTEMPTS} attempts`
          : "Held email summary failed, retrying in an hour",
        result.error,
      );
      continue;
    }
  }
}

export async function emailPolicySnapshot() {
  const row = await policyRow();
  const off = parseKinds(row.disabled_kinds);
  return {
    kinds: EMAIL_KINDS.map((kind) => ({
      id: kind,
      ...EMAIL_KIND_DETAILS[kind],
      enabled: !off.includes(kind),
    })),
    limits: { hourly: row.hourly_limit, daily: row.daily_limit },
    usage: (await countUsed.get()) ?? { hour: 0, day: 0 },
    held: (await countHeld.get())?.n ?? 0,
  };
}

export async function sendWithinLimit(
  send: () => Promise<{ sent: boolean; error?: string }>,
): Promise<"sent" | "limit" | "failed"> {
  const slot = await reserveSlot();
  if (slot === null) return "limit";
  const result = await send().catch(() => ({ sent: false }));
  if (result.sent) return "sent";
  await deleteSend.run(slot);
  return "failed";
}
