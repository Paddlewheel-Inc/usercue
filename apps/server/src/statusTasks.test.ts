import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "suggestions create one linked task when they move, only when it is turned on",
  () =>
    withDatabase(`
    ${staffSession}
    import { memberRoleId, setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    globalThis.fetch = async () => Response.json({});
    const board = await db.query("SELECT slug FROM boards LIMIT 1").get();
    const staffId = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;
    const call = (path, method = "GET", body, as = headers) =>
      app.request("http://localhost/api" + path, { method, headers: as, body: body && JSON.stringify(body) });
    const addPost = async (title) => (await (await call("/posts", "POST", { board: board.slug, title })).json()).id;
    const tasksOf = (id) =>
      db.query("SELECT t.title, t.status, t.manager_id FROM tasks t JOIN task_posts tp ON tp.task_id = t.id WHERE tp.post_id = ?").all(id);

    const member = (await db.query("INSERT INTO users (name,email) VALUES ('Member','member@example.test') RETURNING id").get()).id;
    await setUserRoles(member, [await memberRoleId()]);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,4102444800)").run(sessionKey(token), member);
    const memberHeaders = { Cookie: "sid=" + token, "Content-Type": "application/json" };
    assert.equal((await call("/settings", "PATCH", { taskOnPlanned: true }, memberHeaders)).status, 403);

    const off = await addPost("Off by default");
    await call("/posts/" + off, "PATCH", { status: "planned" });
    assert.equal((await tasksOf(off)).length, 0);

    const saved = await (await call("/settings", "PATCH", { taskOnPlanned: true, assignmentMode: "manual" })).json();
    assert.equal(saved.taskOnPlanned, true);
    assert.equal(saved.taskOnProgress, false);

    const progress = await addPost("Only planned is on");
    await call("/posts/" + progress, "PATCH", { status: "in_progress" });
    assert.equal((await tasksOf(progress)).length, 0);

    const planned = await addPost("Dark mode " + "x".repeat(100));
    await call("/posts/" + planned, "PATCH", { status: "planned", assigneeId: staffId });
    const [task] = await tasksOf(planned);
    assert.equal(task.status, "todo");
    assert.equal(task.manager_id, staffId);
    assert.ok(task.title.startsWith("Dark mode"));

    await call("/settings", "PATCH", { taskOnProgress: true });
    await call("/posts/" + planned, "PATCH", { status: "planned" });
    await call("/posts/" + planned, "PATCH", { status: "in_progress" });
    await call("/posts/" + planned, "PATCH", { status: "open" });
    await call("/posts/" + planned, "PATCH", { status: "planned" });
    assert.equal((await tasksOf(planned)).length, 1);

    const commented = await addPost("Moved with a comment");
    const res = await call("/posts/" + commented + "/comments", "POST", { body: "<p>On it</p>", status: "in_progress" });
    assert.equal(res.status, 201);
    assert.deepEqual((await tasksOf(commented)).map((row) => row.status), ["in_progress"]);
  `),
  30000,
);
