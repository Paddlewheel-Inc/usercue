import { stripHtml } from "@usercue/shared";
import { db } from "./db";
import { announceShipped } from "./shipping";
import { emitWebhook } from "./webhooks";
import { changelogFlags } from "./workspace";

interface DueEntry {
  id: number;
  title: string;
  body: string;
  published_at: number;
}

const claimDueEntries = db.query<DueEntry>(
  `UPDATE changelog_entries
   SET announced_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE announced_at IS NULL
     AND published_at IS NOT NULL
     AND published_at <= EXTRACT(EPOCH FROM NOW())::BIGINT
   RETURNING id, title, body, published_at`,
);
const listEntryPosts = db.query<{ post_id: number }>(
  "SELECT post_id FROM changelog_posts WHERE entry_id = ? ORDER BY position, post_id",
);

export async function announceChangelog(origin = ""): Promise<void> {
  if (!(await changelogFlags()).enabled) return;
  for (const entry of await claimDueEntries.all()) {
    const postIds = (await listEntryPosts.all(entry.id)).map((row) => row.post_id);
    await emitWebhook("changelog.published", {
      id: entry.id,
      title: entry.title,
      body: stripHtml(entry.body),
      postId: postIds[0] ?? null,
      postIds,
      publishedAt: entry.published_at,
      url: origin ? `${origin}/changelog/${entry.id}` : null,
    });
    for (const postId of postIds) await announceShipped(postId, origin);
  }
}
