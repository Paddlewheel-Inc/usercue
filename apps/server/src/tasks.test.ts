import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("concurrent task edits keep both changes", () =>
  withDatabase(
    staffSession +
      `
    const task = await db.query("INSERT INTO tasks (title,creator_name) VALUES ('Idea','Staff') RETURNING id").get();
    const patch = (body) => app.request("/api/tasks/" + task.id, {
      method: "PATCH", headers, body: JSON.stringify(body)
    });
    const locked = Promise.withResolvers();
    const release = Promise.withResolvers();
    const holder = db.transaction(async () => {
      await db.query("SELECT id FROM tasks WHERE id = ? FOR UPDATE").get(task.id);
      locked.resolve();
      await release.promise;
    });
    await locked.promise;
    const edits = Promise.all([patch({ title: "New title" }), patch({ priority: "high" })]);
    try {
      const waiting = db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = current_setting('application_name') AND cardinality(pg_blocking_pids(pid)) > 0");
      let n = 0;
      for (let i = 0; i < 200 && n < 2; i++) {
        n = (await waiting.get()).n;
        if (n < 2) await Bun.sleep(5);
      }
      assert.ok(n >= 2, "both edits reached the locked task");
    } finally {
      release.resolve();
      await holder;
    }
    assert.deepEqual((await edits).map(r => r.status), [200, 200]);
    const saved = await db.query("SELECT title,priority FROM tasks WHERE id = ?").get(task.id);
    assert.deepEqual(saved, { title: "New title", priority: "high" });
  `,
  ),
);
