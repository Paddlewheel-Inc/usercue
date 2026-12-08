import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a post shows the changelog update it is planned for until that update ships",
  () =>
    withDatabase(`
    ${staffSession}
    await db.exec("UPDATE workspace SET changelog_enabled = 1");
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const post = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Dark mode', 'x') RETURNING id").get(board.id);
    const entry = (title, publishedAt) =>
      db.query("INSERT INTO changelog_entries (title, author_name, published_at) VALUES (?, 'Staff', ?) RETURNING id").get(title, publishedAt);
    const link = (entryId) => db.query("INSERT INTO changelog_posts (entry_id, post_id) VALUES (?, ?)").run(entryId, post.id);
    const read = async () => {
      const res = await app.request("/api/posts/" + post.id);
      const json = await res.json();
      return { shippedIn: json.shippedIn, plannedIn: json.plannedIn };
    };

    assert.deepEqual(await read(), { shippedIn: null, plannedIn: null });

    const draft = await entry("v1.6.0", null);
    await link(draft.id);
    assert.deepEqual((await read()).plannedIn, { id: draft.id, title: "v1.6.0", scheduledFor: null });

    const soon = Math.floor(Date.now() / 1000) + 86400;
    const scheduled = await entry("v1.5.0", soon);
    await link(scheduled.id);
    assert.deepEqual((await read()).plannedIn, { id: scheduled.id, title: "v1.5.0", scheduledFor: soon });

    const past = Math.floor(Date.now() / 1000) - 60;
    await db.query("UPDATE changelog_entries SET published_at = ? WHERE id = ?").run(past, scheduled.id);
    const shipped = await read();
    assert.deepEqual(shipped.shippedIn, { id: scheduled.id, title: "v1.5.0", publishedAt: past });
    assert.equal(shipped.plannedIn.title, "v1.6.0");

    await db.exec("UPDATE workspace SET changelog_enabled = 0");
    assert.deepEqual(await read(), { shippedIn: null, plannedIn: null });
  `),
  30000,
);
