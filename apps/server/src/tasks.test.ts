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

test.skipIf(!process.env.TEST_DATABASE_URL)("task filters and counts apply before pagination", () =>
  withDatabase(
    staffSession +
      `
    await db.exec("INSERT INTO tasks (title,creator_name) SELECT 'Task ' || n, 'Staff' FROM generate_series(1,205) n");
    const first = await db.query("UPDATE tasks SET title = 'Old 50%_ item' WHERE id = (SELECT min(id) FROM tasks) RETURNING id").get();
    await db.query("INSERT INTO tasks (title,creator_name,parent_id,priority) VALUES ('Child','Staff',?,'low')").run(first.id);
    const get = async (path) => {
      const r = await app.request("/api/tasks" + path, { headers }); assert.equal(r.status, 200); return r.json();
    };
    assert.equal((await get("")).length, 200);
    assert.equal((await get("?limit=10&offset=200")).length, 6);
    assert.deepEqual((await get("?q=50%25_&subtasks=false")).map(t => t.id), [first.id]);
    assert.deepEqual((await get("?q=old&priority=low")).map(t => t.title), ["Child"]);
    assert.deepEqual(await get("/counts?q=old"), { total: 2, open: 2, overdue: 0, blocked: 0 });
  `,
  ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a title search skips parent titles and lists an exact match first",
  () =>
    withDatabase(
      staffSession +
        `
    const parent = await db.query("INSERT INTO tasks (title,creator_name) VALUES ('Launch','Staff') RETURNING id").get();
    await db.query("INSERT INTO tasks (title,creator_name,parent_id) SELECT 'Step ' || n, 'Staff', ?::int FROM generate_series(1,205) n").run(parent.id);
    await db.exec("INSERT INTO tasks (title,creator_name) SELECT 'Launch plan ' || n, 'Staff' FROM generate_series(1,205) n");
    const get = async (path) => {
      const r = await app.request("/api/tasks" + path, { headers }); assert.equal(r.status, 200); return r.json();
    };
    const found = await get("?status=open&title=launch");
    assert.equal(found.length, 200);
    assert.equal(found[0].id, parent.id);
    assert.ok(found.every(t => t.title.toLowerCase().includes("launch")));
    assert.deepEqual(await get("/counts?title=launch"), { total: 206, open: 206, overdue: 0, blocked: 0 });
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a task whose members can't be saved is not created at all",
  () =>
    withDatabase(
      staffSession +
        `
    const staff = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    await db.exec(\`
      CREATE FUNCTION refuse_member() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'member storage is broken'; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER refuse_member BEFORE INSERT ON task_members FOR EACH ROW EXECUTE FUNCTION refuse_member();
    \`);
    console.error = () => {};
    const created = await app.request("/api/tasks", {
      method: "POST", headers, body: JSON.stringify({ title: "Half made", memberIds: [staff.id] }),
    });
    assert.equal(created.status, 500);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM tasks").get()).n, 0);
  `,
    ),
);
