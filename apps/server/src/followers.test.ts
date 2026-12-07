import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "followers get one notice per event and unfollowing stops them",
  () =>
    withDatabase(`
    ${staffSession}
    import { env } from "./apps/server/src/env";
    import { sessionKey } from "./apps/server/src/secret";
    import { deliverAnnouncements } from "./apps/server/src/deliveries";
    const sent = [];
    globalThis.fetch = async (url, options) => {
      sent.push(JSON.parse(options.body));
      return Response.json({ id: "ok" });
    };
    env.postboundApiKey = "fixture"; env.postboundFrom = "staff@example.test";
    await db.exec("UPDATE workspace SET postbound_enabled = 1");
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas')");
    const people = {};
    for (const name of ["author", "both", "follower", "quitter", "unvoter", "legacy"]) {
      const user = await db.query("INSERT INTO users (name,email) VALUES (?, ?) RETURNING id").get(name, name + "@example.test");
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)").run(sessionKey(token), user.id, 4102444800);
      people[name] = { id: user.id, headers: { Cookie: "sid=" + token + "; vid=visitor" + user.id + "abcdefghijkl", "Content-Type": "application/json" } };
    }
    const call = (who, method, path, body) => app.request("http://localhost/api" + path, {
      method, headers: who === "staff" ? headers : people[who].headers, body: body && JSON.stringify(body),
    });
    const created = await call("author", "POST", "/posts", { board: "ideas", title: "Dark mode" });
    assert.equal(created.status, 201);
    const post = (await created.json()).id;
    assert.equal((await call("both", "POST", "/posts/" + post + "/vote")).status, 200);
    assert.equal((await call("both", "POST", "/posts/" + post + "/follow")).status, 200);
    assert.equal((await call("follower", "POST", "/posts/" + post + "/follow")).status, 200);
    await call("quitter", "POST", "/posts/" + post + "/vote");
    assert.equal((await call("quitter", "DELETE", "/posts/" + post + "/follow")).status, 200);
    await call("unvoter", "POST", "/posts/" + post + "/vote");
    await call("unvoter", "POST", "/posts/" + post + "/vote");
    await db.query("INSERT INTO votes (post_id,voter_id,user_id) VALUES (?, 'legacy', ?)").run(post, people.legacy.id);
    const state = async (who) => (await (await call(who, "GET", "/posts/" + post + "/follow")).json()).following;
    assert.deepEqual(
      await Promise.all(["author", "both", "follower", "quitter", "unvoter", "legacy"].map(state)),
      [true, true, true, false, false, true],
    );
    const anonymous = await app.request("http://localhost/api/posts/" + post + "/follow", { method: "POST" });
    assert.equal(anonymous.status, 401);

    const expected = ["author", "both", "follower", "legacy"].map((name) => people[name].id).sort((a, b) => a - b);
    const noticed = async (kind) =>
      (await db.query("SELECT user_id FROM notifications WHERE kind = ? ORDER BY user_id").all(kind)).map((row) => row.user_id);

    assert.equal((await call("staff", "PATCH", "/posts/" + post, { status: "planned" })).status, 200);
    assert.deepEqual(await noticed("status"), expected);

    const mention = '<p>Thanks <span data-mention="' + people.both.id + '" contenteditable="false">@both</span></p>';
    assert.equal((await call("staff", "POST", "/posts/" + post + "/comments", { body: mention })).status, 201);
    for (let i = 0; i < 50 && (await noticed("comment")).length < 3; i++) await Bun.sleep(20);
    await Bun.sleep(100);
    assert.deepEqual(await noticed("mention"), [people.both.id]);
    assert.deepEqual(await noticed("comment"), expected.filter((id) => id !== people.both.id));

    assert.equal((await call("staff", "PATCH", "/posts/" + post, { status: "complete" })).status, 200);
    const staffId = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;
    assert.deepEqual(await noticed("shipped"), [staffId, ...expected].sort((a, b) => a - b));
    assert.equal((await noticed("status")).length, expected.length);

    sent.length = 0;
    await deliverAnnouncements();
    const byPerson = {};
    for (const mail of sent) byPerson[mail.to] = [...(byPerson[mail.to] ?? []), mail.subject];
    assert.deepEqual(Object.keys(byPerson).sort(), ["author", "both", "follower", "legacy", "staff"].map((n) => n + "@example.test"));
    assert.deepEqual(byPerson["both@example.test"].sort(), ["Complete: Dark mode", "Planned: Dark mode"]);
    assert.deepEqual(byPerson["follower@example.test"].sort(), ["Complete: Dark mode", "Planned: Dark mode", "Staff replied on “Dark mode”"]);
    assert.ok(sent.every((mail) => mail.html.includes("/unsubscribe/")));

    await db.query("UPDATE users SET email_updates = 0 WHERE id = ?").run(people.follower.id);
    await call("staff", "PATCH", "/posts/" + post, { status: "planned" });
    const queued = await db.query("SELECT user_id FROM announcement_deliveries ORDER BY user_id").all();
    assert.ok(!queued.some((row) => row.user_id === people.follower.id));
  `),
  30000,
);
