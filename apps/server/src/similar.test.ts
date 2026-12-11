import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "similar posts rank the closest match first and leave out posts the viewer can't see",
  () =>
    withDatabase(`
    const { app } = await import("./apps/server/src/app");
    const ideas = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const internal = await db.query("INSERT INTO boards (slug, name, visibility) VALUES ('internal', 'Internal', 'members') RETURNING id").get();
    const post = (board, title, body, votes) =>
      db.query("INSERT INTO posts (board_id, title, body, author_name, vote_count) VALUES (?, ?, ?, 'x', ?) RETURNING id").get(board, title, body, votes);
    const exact = await post(ideas.id, "Export reports to CSV", "", 1);
    const partial = await post(ideas.id, "Export invoices", "Send monthly reports to accounting", 9);
    await post(ideas.id, "Dark mode", "Easier on the eyes at night", 50);
    await post(internal.id, "Export reports to CSV every week", "", 99);

    const res = await app.request("/api/posts/similar?q=" + encodeURIComponent("Export the reports as CSV"));
    assert.equal(res.status, 200);
    const { posts } = await res.json();
    assert.deepEqual(posts.map((item) => item.id), [exact.id, partial.id]);
  `),
  30000,
);
