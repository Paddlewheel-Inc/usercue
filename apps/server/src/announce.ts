import { stripHtml } from "@usercue/shared";
import { db } from "./db";
import { queueShipped } from "./shipping";
import { queueChangelogWebhook } from "./webhooks";
import { changelogFlags } from "./workspace";

interface DueEntry {
  id: number;
  title: string;
  body: string;
  published_at: number;
}

const due = "announced_at IS NULL AND published_at <= EXTRACT(EPOCH FROM NOW())::bigint";
const listDue = db.query<{ id: number }>(
  `SELECT id FROM changelog_entries WHERE ${due} ORDER BY published_at, id`,
);
const claimEntry = db.query<DueEntry>(
  `UPDATE changelog_entries SET announced_at = EXTRACT(EPOCH FROM NOW())::bigint
   WHERE id = ? AND ${due} RETURNING id, title, body, published_at`,
);
const listEntryPosts = db.query<{ post_id: number }>(
  "SELECT post_id FROM changelog_posts WHERE entry_id = ? ORDER BY position, post_id",
);

export async function announceChangelog(origin = "") {
  if (!(await changelogFlags()).enabled) return;
  for (const { id } of await listDue.all()) {
    try {
      await db.transaction(async () => {
        const entry = await claimEntry.get(id);
        if (!entry) return;
        const postIds = (await listEntryPosts.all(id)).map((row) => row.post_id);
        await queueChangelogWebhook({
          id,
          title: entry.title,
          body: stripHtml(entry.body),
          postId: postIds[0] ?? null,
          postIds,
          publishedAt: entry.published_at,
          url: origin ? `${origin}/changelog/${id}` : null,
        });
        for (const postId of [...postIds].sort((a, b) => a - b)) await queueShipped(postId, origin);
      });
    } catch (error) {
      console.error(`Could not queue changelog entry ${id}`, error);
    }
  }
}
