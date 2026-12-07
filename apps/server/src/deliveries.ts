import { db } from "./db";
import { deliverShippedEmail } from "./shipping";
import { deliverChangelogWebhook } from "./webhooks";

interface Delivery {
  id: number;
  user_id: number | null;
  post_id: number | null;
  webhook_id: number | null;
  body: string;
  attempts: number;
}

// The lease has to outlast the slowest send. SMTP gives up after 60 seconds, Postbound after 15, and
// a webhook after two 8-second attempts, so no delivery is still in flight when its claim lapses.
const claim = db.query<Delivery>(
  `UPDATE announcement_deliveries SET attempts = attempts + 1, available_at = now() + interval '5 minutes'
   WHERE id = (SELECT id FROM announcement_deliveries WHERE available_at <= now()
     ORDER BY available_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
   RETURNING *`,
);
const finish = db.query("DELETE FROM announcement_deliveries WHERE id = ? AND attempts = ?");
const retry = db.query(
  "UPDATE announcement_deliveries SET available_at = now() + ?::int * interval '1 second' WHERE id = ? AND attempts = ?",
);

async function drain() {
  for (let i = 0; i < 50; i++) {
    const job = await claim.get();
    if (!job) return;
    try {
      if (job.webhook_id !== null) await deliverChangelogWebhook(job.webhook_id, job.body);
      else await deliverShippedEmail(job.user_id!, job.post_id!, job.body);
      await finish.run(job.id, job.attempts);
    } catch (error) {
      console.error(`Announcement delivery ${job.id} failed`, error);
      const delay = Math.min(3600, 60 * 2 ** Math.min(6, job.attempts - 1));
      await retry.run(delay, job.id, job.attempts);
    }
  }
}

export async function deliverAnnouncements() {
  await Promise.all(Array.from({ length: 4 }, drain));
}
