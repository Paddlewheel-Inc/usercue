import type { ChangelogSection } from "@usercue/shared";
import { db } from "./db";
import { renderEmail, withWatermark } from "./emailTemplates";
import { emailEnabled, emailPage, escapeHtml, plainSubject, sendEmail } from "./mail";
import { releaseSlot, reserveSlot } from "./mailpolicy";
import { signPayload, verifyPayload } from "./secret";
import { changelogFlags, workspaceBranding } from "./workspace";

const PREFIX = "changelog-sub";
export const MAX_ATTEMPTS = 5;

export const subscriberToken = (id: number) => signPayload(`${PREFIX}:${id}`);

export function parseSubscriberToken(token: string): number | null {
  const [prefix, value] = verifyPayload(token)?.split(":") ?? [];
  const id = Number(value);
  return prefix === PREFIX && Number.isInteger(id) && id > 0 ? id : null;
}

const now = "EXTRACT(EPOCH FROM NOW())::bigint";
const upsert = db.query(
  `INSERT INTO changelog_subscribers (email, requested_at, confirmed_at, kinds)
   VALUES ($email, ${now}, ${now}, $kinds)
   ON CONFLICT (email) DO UPDATE SET kinds = EXCLUDED.kinds, confirmed_at = EXCLUDED.confirmed_at`,
);
const findByEmail = db.query<{ kinds: string }>(
  "SELECT kinds FROM changelog_subscribers WHERE email = ? AND confirmed_at IS NOT NULL",
);
const deleteByEmail = db.query("DELETE FROM changelog_subscribers WHERE email = ?");
const findSubscriber = db.query<{ email: string }>(
  "SELECT email FROM changelog_subscribers WHERE id = ?",
);
const deleteRow = db.query("DELETE FROM changelog_subscribers WHERE id = ?");
const deleteForUser = db.query(
  `DELETE FROM changelog_subscribers s USING users u
   WHERE u.id = ? AND s.email = lower(u.email)
     AND NOT EXISTS (SELECT 1 FROM users o WHERE o.id <> u.id AND lower(o.email) = s.email)`,
);

export const hasSubscription = async (id: number) => Boolean(await findSubscriber.get(id));
export const subscriptionKinds = async (email: string) => {
  const row = await findByEmail.get(email.toLowerCase());
  return row ? row.kinds.split(",").filter(Boolean) : null;
};
export const subscribe = (email: string, kinds: ChangelogSection[]) =>
  upsert.run({ email: email.toLowerCase(), kinds: kinds.join(",") });
export const unsubscribeEmail = (email: string) => deleteByEmail.run(email.toLowerCase());
export const removeSubscription = (id: number) => deleteRow.run(id);
export const unsubscribeUser = (userId: number) => deleteForUser.run(userId);

const queue = db.query(
  `INSERT INTO changelog_deliveries (subscriber_id, entry_id, origin)
   SELECT id, $entry::int, $origin FROM changelog_subscribers s WHERE confirmed_at IS NOT NULL
     AND (kinds = ''
       OR NOT EXISTS (SELECT 1 FROM changelog_sections WHERE entry_id = $entry::int)
       OR EXISTS (SELECT 1 FROM changelog_sections
         WHERE entry_id = $entry::int AND label = ANY(string_to_array(s.kinds, ','))))
   ON CONFLICT DO NOTHING`,
);

export async function queueChangelogEmails(entryId: number, origin: string) {
  if (origin && (await emailEnabled())) await queue.run({ entry: entryId, origin });
}

interface Delivery {
  subscriber_id: number;
  entry_id: number;
  origin: string;
  attempts: number;
}

const claim = db.query<Delivery>(
  `UPDATE changelog_deliveries SET attempts = attempts + 1, available_at = ${now} + 300
   WHERE (subscriber_id, entry_id) = (SELECT subscriber_id, entry_id FROM changelog_deliveries
     WHERE available_at <= ${now} ORDER BY available_at, subscriber_id LIMIT 1
     FOR UPDATE SKIP LOCKED)
   RETURNING subscriber_id, entry_id, origin, attempts`,
);
const finish = db.query(
  "DELETE FROM changelog_deliveries WHERE subscriber_id = ? AND entry_id = ?",
);
const postpone = db.query(
  `UPDATE changelog_deliveries SET attempts = attempts - 1, available_at = ${now} + 3600
   WHERE subscriber_id = ? AND entry_id = ?`,
);
const findEntry = db.query<{ title: string }>(
  `SELECT title FROM changelog_entries WHERE id = ? AND published_at <= ${now}`,
);

async function sendUpdate(to: string, job: Delivery, title: string) {
  const email = await renderEmail("changelog", {
    site: (await workspaceBranding()).name,
    title: plainSubject(title) || "New update",
  });
  const token = subscriberToken(job.subscriber_id);
  const pageUrl = `${job.origin}/subscription/${token}`;
  return sendEmail({
    to,
    subject: email.subject,
    senderName: email.senderName,
    html: emailPage({
      heading: email.heading,
      intro: email.message,
      action: { label: email.button, url: `${job.origin}/changelog/${job.entry_id}` },
      footer: withWatermark(
        `<a href="${escapeHtml(pageUrl)}" style="color:#a1a1aa;text-decoration:underline">Unsubscribe from these emails</a>`,
        email.watermark,
      ),
    }),
    unsubscribe: {
      kind: "updates",
      pageUrl,
      apiUrl: `${job.origin}/api/changelog-subscribers/${token}/unsubscribe`,
    },
  });
}

export async function deliverChangelogEmails() {
  for (let i = 0; i < 50; i++) {
    const job = await claim.get();
    if (!job) return;
    const subscriber = await findSubscriber.get(job.subscriber_id);
    const entry = await findEntry.get(job.entry_id);
    if (!subscriber || !entry || !(await changelogFlags()).enabled || !(await emailEnabled())) {
      await finish.run(job.subscriber_id, job.entry_id);
      continue;
    }
    const slot = await reserveSlot();
    if (slot === null) {
      await postpone.run(job.subscriber_id, job.entry_id);
      return;
    }
    const result = await sendUpdate(subscriber.email, job, entry.title).catch(() => ({
      sent: false,
    }));
    if (!result.sent) await releaseSlot(slot);
    if (result.sent || job.attempts >= MAX_ATTEMPTS) {
      await finish.run(job.subscriber_id, job.entry_id);
    }
  }
}
