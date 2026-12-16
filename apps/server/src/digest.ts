import { db } from "./db";
import { type DigestSection, emailEnabled, sendDigestEmail } from "./mail";
import { emailKindEnabled, noteEmailSent } from "./mailpolicy";
import { jobOrigin } from "./origin";
import { unsubscribeLinks } from "./unsubscribe";
import { userStaffSql } from "./visibility";
import { getWorkspace } from "./workspace";

const DAY_SECONDS = 24 * 60 * 60;
const ITEMS_PER_SECTION = 5;
const BATCH_SIZE = 100;
const MAX_ATTEMPTS = 3;

interface PostLine {
  id: number;
  title: string;
  votes: number;
}

interface Recipient {
  id: number;
  since_at: number;
  until_at: number;
}

const claimDigest = db.query<{ digest_last_sent_at: number }>(
  `UPDATE workspace
   SET digest_last_sent_at = $now
   WHERE id = 1 AND digest_enabled = 1 AND digest_last_sent_at <= $cutoff
   RETURNING digest_last_sent_at`,
);
const newPosts = db.query<PostLine>(
  `SELECT id, title, vote_count AS votes
   FROM posts
   WHERE created_at >= ? AND created_at < ?
   ORDER BY vote_count DESC, id DESC
   LIMIT ${ITEMS_PER_SECTION}`,
);
const trendingPosts = db.query<PostLine>(
  `SELECT p.id, p.title, COUNT(*)::int AS votes
   FROM votes v
   JOIN posts p ON p.id = v.post_id
   WHERE v.voter_id NOT LIKE 'import:%' AND v.created_at >= ? AND v.created_at < ? AND p.created_at < ?
   GROUP BY p.id
   ORDER BY votes DESC, p.id DESC
   LIMIT ${ITEMS_PER_SECTION}`,
);
const shippedPosts = db.query<PostLine>(
  `SELECT p.id, p.title, p.vote_count AS votes
   FROM posts p
   WHERE EXISTS (
     SELECT 1
     FROM status_changes sc
     JOIN workflow_statuses s ON s.id = sc.status
     WHERE sc.post_id = p.id AND s.category = 'complete' AND sc.created_at >= ? AND sc.created_at < ?
   )
   ORDER BY p.vote_count DESC, p.id DESC
   LIMIT ${ITEMS_PER_SECTION}`,
);
const eligible = `u.suspended=0 AND u.kind='person' AND u.email_digest=1 AND u.email IS NOT NULL AND u.email<>'' AND ${userStaffSql("u.id")}`;
const queueDigest = db.query(`
 INSERT INTO digest_deliveries(user_id,since_at,until_at)
 SELECT u.id,?,? FROM users u WHERE ${eligible}`);
const pending = db.query<Recipient>(`
 SELECT u.id,d.since_at,d.until_at
 FROM digest_deliveries d JOIN users u ON u.id=d.user_id
 WHERE d.user_id>? AND d.available_at<=? AND ${eligible}
 ORDER BY d.user_id LIMIT ${BATCH_SIZE}`);
const reserve = db.query<{ attempts: number; email: string }>(`
 UPDATE digest_deliveries d SET attempts=d.attempts+1, available_at=?
 FROM users u WHERE u.id=d.user_id AND d.user_id=? AND d.until_at=? AND d.available_at<=?
 AND ${eligible} RETURNING d.attempts,u.email`);
const finish = db.query("DELETE FROM digest_deliveries WHERE user_id=? AND until_at=?");

function isDue(now: Date, day: number, hour: number): boolean {
  const weekday = ((now.getUTCDay() + 6) % 7) + 1;
  return weekday === day && now.getUTCHours() >= hour;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function section(
  heading: string,
  origin: string,
  rows: PostLine[],
  note: (row: PostLine) => string,
): DigestSection {
  return {
    heading,
    items: rows.map((row) => ({
      title: row.title,
      url: `${origin}/post/${row.id}`,
      note: note(row),
    })),
  };
}

export async function runDigest(now = new Date()): Promise<void> {
  const started = Date.now();
  const workspace = await getWorkspace();
  if (!workspace.digest_enabled) return;
  const seconds = Math.floor(now.getTime() / 1000);
  const due =
    isDue(now, workspace.digest_day, workspace.digest_hour) &&
    workspace.digest_last_sent_at <= seconds - 6 * DAY_SECONDS;
  if (
    !due &&
    !(await db.query("SELECT 1 FROM digest_deliveries WHERE available_at<=? LIMIT 1").get(seconds))
  )
    return;
  const origin = jobOrigin();
  if (!origin || !(await emailEnabled()) || !(await emailKindEnabled("digest"))) return;
  if (due) {
    await db.transaction(async () => {
      const claimed = await claimDigest.get({ now: seconds, cutoff: seconds - 6 * DAY_SECONDS });
      if (!claimed) return;
      await db.exec("DELETE FROM digest_deliveries");
      await queueDigest.run(workspace.digest_last_sent_at || seconds - 7 * DAY_SECONDS, seconds);
    });
  }
  let cursor = 0;
  let sections: DigestSection[] | undefined;
  let week = 0;
  while (true) {
    const batch = await pending.all(cursor, seconds);
    if (!batch.length) return;
    for (const recipient of batch) {
      cursor = recipient.id;
      if (!sections || week !== recipient.until_at) {
        week = recipient.until_at;
        sections = await digestSections(origin, recipient.since_at, week);
        if (!sections.length) {
          await db.query("DELETE FROM digest_deliveries WHERE until_at=?").run(week);
          return;
        }
      }
      if (!(await emailKindEnabled("digest")) || !(await getWorkspace()).digest_enabled) return;
      const reservedAt = seconds + Math.floor((Date.now() - started) / 1000);
      const slot = await reserve.get(reservedAt + 300, recipient.id, week, seconds);
      if (!slot) continue;
      try {
        const result = await sendDigestEmail({
          to: slot.email,
          siteName: workspace.site_name,
          url: `${origin}/admin`,
          accountUrl: `${origin}/account`,
          unsubscribe: unsubscribeLinks(origin, recipient.id, "digest"),
          sections,
        });
        if (!result.sent) throw new Error(result.error || "Delivery failed");
      } catch (error) {
        console.error(`Weekly digest to user ${recipient.id} failed`, error);
        if (slot.attempts >= MAX_ATTEMPTS) await finish.run(recipient.id, week);
        continue;
      }
      await finish.run(recipient.id, week);
      await noteEmailSent();
    }
  }
}

async function digestSections(origin: string, since: number, until: number) {
  return [
    section("New suggestions", origin, await newPosts.all(since, until), (row) =>
      plural(row.votes, "vote", "votes"),
    ),
    section(
      "Gaining votes",
      origin,
      await trendingPosts.all(since, until, since),
      (row) => `${plural(row.votes, "new vote", "new votes")} this week`,
    ),
    section("Shipped", origin, await shippedPosts.all(since, until), (row) =>
      plural(row.votes, "vote", "votes"),
    ),
  ].filter((entry) => entry.items.length > 0);
}
