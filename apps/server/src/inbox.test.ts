import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "pruning an audience keeps each person's newest notifications in one go",
  () =>
    withDatabase(`
    const { KEEP_PER_USER, pruneInboxes } = await import("./apps/server/src/inbox");
    const ids = [];
    for (const name of ["full", "over", "untouched"]) {
      const user = await db.query("INSERT INTO users (name, email) VALUES (?, ?) RETURNING id").get(name, name + "@example.test");
      ids.push(user.id);
    }
    const [full, over, untouched] = ids;
    const fill = db.query(
      \`INSERT INTO notifications (user_id, kind, actor_name, title, excerpt, path, created_at)
       SELECT ?, 'status', '', 'Notice ' || n, '', '/post/1', n FROM generate_series(1, ?::int) AS n\`,
    );
    await fill.run(full, KEEP_PER_USER);
    await fill.run(over, KEEP_PER_USER + 5);
    await fill.run(untouched, KEEP_PER_USER + 5);
    await pruneInboxes([]);
    await pruneInboxes([full, over]);
    const counts = await db.query(
      "SELECT user_id, COUNT(*)::int AS n, MIN(created_at)::int AS oldest FROM notifications GROUP BY user_id ORDER BY user_id",
    ).all();
    assert.deepEqual(counts, [
      { user_id: full, n: KEEP_PER_USER, oldest: 1 },
      { user_id: over, n: KEEP_PER_USER, oldest: 6 },
      { user_id: untouched, n: KEEP_PER_USER + 5, oldest: 1 },
    ]);
  `),
);
