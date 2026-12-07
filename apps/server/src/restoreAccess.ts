import { db } from "./db";
import { emailEnabled } from "./mail";
import { emailKindEnabled, sendWithinLimit } from "./mailpolicy";
import { createResetToken, resetUrl } from "./password-reset";
import { sendResetEmail } from "./routes/password";
import { getWorkspace, oauthOnly } from "./workspace";

export const SETUP_LINK_TTL = 7 * 24 * 60 * 60;

interface PendingPerson {
  id: number;
  name: string;
  email: string;
  emailed_at: number | null;
}

const markRestored = db.query(
  `INSERT INTO restored_password_setup (user_id)
   SELECT u.id FROM users u
   WHERE u.id <> ? AND COALESCE(u.email, '') <> '' AND u.password_hash = '' AND u.suspended = 0
     AND NOT EXISTS (SELECT 1 FROM oauth_accounts o WHERE o.user_id = u.id)
   ON CONFLICT (user_id) DO NOTHING`,
);
const listPending = db.query<PendingPerson>(
  `SELECT u.id, u.name, u.email, r.emailed_at
   FROM restored_password_setup r
   JOIN users u ON u.id = r.user_id
   WHERE COALESCE(u.email, '') <> '' AND u.password_hash = '' AND u.suspended = 0
     AND NOT EXISTS (SELECT 1 FROM oauth_accounts o WHERE o.user_id = u.id)
   ORDER BY lower(u.name), u.id`,
);
const markEmailed = db.query(
  "UPDATE restored_password_setup SET emailed_at = EXTRACT(EPOCH FROM NOW())::BIGINT WHERE user_id = ?",
);

export async function noteRestoredAccounts(restorerId: number) {
  await markRestored.run(restorerId);
}

export async function pendingPasswordSetup(): Promise<PendingPerson[]> {
  if (await oauthOnly()) return [];
  return listPending.all();
}

export async function canEmailSetupLinks(origin: string | null) {
  return Boolean(origin) && (await emailEnabled()) && (await emailKindEnabled("invite"));
}

export async function passwordSetupSummary(origin: string | null) {
  const people = await pendingPasswordSetup();
  return {
    pending: people.length,
    emailed: people.filter((person) => person.emailed_at !== null).length,
    canEmail: people.length > 0 && (await canEmailSetupLinks(origin)),
  };
}

export async function emailSetupLinks(origin: string, ownerId: number) {
  const people = await pendingPasswordSetup();
  const site = (await getWorkspace()).site_name.trim() || "UserCue";
  const result = { sent: 0, failed: 0, limited: 0 };
  for (const person of people) {
    if (result.limited) {
      result.limited += 1;
      continue;
    }
    const outcome = await sendWithinLimit(async () => {
      const token = await createResetToken(person.id, ownerId, SETUP_LINK_TTL);
      return sendResetEmail(person.email, resetUrl(origin, token), {
        subject: `Set a password for ${site}`,
        heading: "Set a new password",
        intro: `${site} was moved or restored, and passwords did not come along. Use this link within 7 days to choose a password. It works once.`,
      });
    });
    if (outcome === "sent") {
      result.sent += 1;
      await markEmailed.run(person.id);
    } else if (outcome === "limit") result.limited += 1;
    else result.failed += 1;
  }
  return result;
}

export async function setupLinks(origin: string, ownerId: number) {
  const people = await pendingPasswordSetup();
  const links: { name: string; email: string; url: string }[] = [];
  for (const person of people) {
    const token = await createResetToken(person.id, ownerId, SETUP_LINK_TTL);
    links.push({ name: person.name, email: person.email, url: resetUrl(origin, token) });
  }
  return links;
}
