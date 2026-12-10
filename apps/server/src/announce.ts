import { stripHtml } from "@usercue/shared";
import { queueChangelogEmails } from "./changelogSubscribers";
import { db } from "./db";
import { notifyChangelog, refreshChangelogMessage } from "./notify";
import { emailOrigin } from "./origin";
import { queueShipped } from "./shipping";
import { queueChangelogWebhook } from "./webhooks";
import { changelogFlags } from "./workspace";

interface DueEntry {
  id: number;
  title: string;
  body: string;
  published_at: number;
  author_name: string;
  author_avatar: string | null;
  contributors: string | null;
}

const due = "announced_at IS NULL AND published_at <= EXTRACT(EPOCH FROM NOW())::bigint";
const listDue = db.query<{ id: number }>(
  `SELECT id FROM changelog_entries WHERE ${due} ORDER BY published_at, id`,
);
const columns = `id, title, body, published_at, author_name,
  (SELECT avatar_url FROM users WHERE users.id = author_id) AS author_avatar,
  (SELECT string_agg(u.name, ', ' ORDER BY c.position, u.id)
   FROM changelog_contributors c JOIN users u ON u.id = c.user_id
   WHERE c.entry_id = changelog_entries.id) AS contributors`;
const findPublished = db.query<DueEntry>(
  `SELECT ${columns} FROM changelog_entries
   WHERE id = ? AND published_at <= EXTRACT(EPOCH FROM NOW())::bigint`,
);
const claimEntry = db.query<DueEntry>(
  `UPDATE changelog_entries SET announced_at = EXTRACT(EPOCH FROM NOW())::bigint
   WHERE id = ? AND ${due} RETURNING ${columns}`,
);
const listEntryPosts = db.query<{ post_id: number }>(
  "SELECT post_id FROM changelog_posts WHERE entry_id = ? ORDER BY position, post_id",
);

export async function announceChangelog(origin = "") {
  if (!(await changelogFlags()).enabled) return;
  for (const { id } of await listDue.all()) {
    try {
      let claimed: DueEntry | null | undefined;
      await db.transaction(async () => {
        const entry = await claimEntry.get(id);
        if (!entry) return;
        claimed = entry;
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
        await queueChangelogEmails(id, emailOrigin(origin) ?? "");
        for (const postId of [...postIds].sort((a, b) => a - b)) await queueShipped(postId, origin);
      });
      if (claimed) await notifyChangelog(origin, claimed);
    } catch (error) {
      console.error(`Could not queue changelog entry ${id}`, error);
    }
  }
}

export async function refreshChangelog(id: number, origin: string) {
  if (!(await changelogFlags()).enabled) return;
  const entry = await findPublished.get(id);
  if (entry) await refreshChangelogMessage(origin, entry);
}
