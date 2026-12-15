import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const database = !process.env.TEST_DATABASE_URL;

const people = `
  ${staffSession}
  import { sessionKey } from "./apps/server/src/secret";
  const { ownerRoleId } = await import("./apps/server/src/roles");
  const ownerId = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;
  const role = (name, permissions) =>
    db.query("INSERT INTO roles (name, permissions) VALUES (?, ?) RETURNING id").get(name, JSON.stringify(permissions));
  const person = async (name, roleId, kind = "person") => {
    const user = await db.query("INSERT INTO users (name, email, role_id, kind) VALUES (?, ?, ?, ?) RETURNING id")
      .get(name, kind === "bot" ? null : name.toLowerCase() + "@example.test", roleId ?? null, kind);
    if (roleId) await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(user.id, roleId);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), user.id, 4102444800);
    return { id: user.id, headers: { Cookie: "sid=" + token, "Content-Type": "application/json" } };
  };
  const call = async (who, method, path, body) => {
    const res = await app.request("/api" + path, { method, headers: who, body: body && JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const warn = (who, id, body) => call(who, "POST", "/settings/users/" + id + "/warnings", body);
  const history = (who, id) => call(who, "GET", "/settings/users/" + id + "/warnings");
  const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
  const post = (title, author) =>
    db.query("INSERT INTO posts (board_id, title, author_name, author_id) VALUES (?, ?, 'x', ?) RETURNING id").get(board.id, title, author);
`;

test.skipIf(database)("staff with Warn people warn, list and remove warnings", () =>
  withDatabase(`
    ${people}
    const member = await person("Robin");
    const spam = await post("Buy now", member.id);

    const made = await warn(headers, member.id, { reason: "Please stop posting adverts.\\nNext time you are suspended.", postId: spam.id });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    assert.equal((await warn(headers, member.id, { reason: "Second one" })).status, 201);

    const list = await history(headers, member.id);
    assert.equal(list.status, 200);
    assert.equal(list.json.warnings.length, 2);
    const [second, first] = list.json.warnings;
    assert.equal(second.reason, "Second one");
    assert.equal(second.post, null);
    assert.equal(first.reason, "Please stop posting adverts.\\nNext time you are suspended.");
    assert.equal(first.authorName, "Staff");
    assert.equal(first.authorId, ownerId);
    assert.deepEqual(first.post, { id: spam.id, title: "Buy now", exists: true });

    const inbox = await call(member.headers, "GET", "/messages");
    assert.equal(inbox.json.unread, 2);
    const warning = inbox.json.messages.find((m) => m.body.startsWith("Please stop"));
    assert.equal(warning.kind, "warning");
    assert.equal(warning.subject, "You received a warning about “Buy now”");
    assert.deepEqual(warning.post, { id: spam.id, title: "Buy now", exists: true });
    assert.equal(inbox.json.messages.find((m) => m.body === "Second one").subject, "You received a warning");
    const notices = await db.query("SELECT kind FROM notifications WHERE user_id = ?").all(member.id);
    assert.deepEqual(notices.map((n) => n.kind), ["message", "message"]);

    const users = await call(headers, "GET", "/settings/users");
    assert.equal(users.json.users.find((u) => u.id === member.id).warnings, 2);
    assert.equal(users.json.users.find((u) => u.id === ownerId).warnings, 0);

    await db.query("DELETE FROM posts WHERE id = ?").run(spam.id);
    const afterDelete = (await history(headers, member.id)).json.warnings[1];
    assert.deepEqual(afterDelete.post, { id: null, title: null, exists: false });

    assert.equal((await call(headers, "DELETE", "/settings/users/" + ownerId + "/warnings/" + first.id)).status, 400);
    assert.equal((await call(headers, "DELETE", "/settings/users/" + member.id + "/warnings/99999")).status, 404);
    assert.equal((await call(headers, "DELETE", "/settings/users/" + member.id + "/warnings/" + first.id)).status, 200);
    assert.deepEqual((await history(headers, member.id)).json.warnings.map((w) => w.id), [second.id]);
    assert.equal((await call(headers, "GET", "/settings/users")).json.users.find((u) => u.id === member.id).warnings, 1);

    const audit = await db.query("SELECT action, summary FROM audit_log WHERE action LIKE 'user.warn%' ORDER BY id").all();
    assert.deepEqual(audit, [
      { action: "user.warned", summary: "Warned Robin about “Buy now”" },
      { action: "user.warned", summary: "Warned Robin" },
      { action: "user.warning_removed", summary: "Removed a warning from Robin" },
    ]);

    assert.equal((await warn(headers, member.id, { reason: "   " })).status, 400);
    assert.equal((await warn(headers, member.id, { reason: "x".repeat(1001) })).status, 400);
    assert.equal((await warn(headers, member.id, { reason: "x", postId: 99999 })).status, 404);
    assert.equal((await warn(headers, 99999, { reason: "x" })).status, 404);
  `),
);

test.skipIf(database)(
  "only staff with Warn people can warn, and never above their own access",
  () =>
    withDatabase(`
    ${people}
    const member = await person("Robin");
    const support = await person("Sam", (await role("Support", ["dashboard", "manage_users"])).id);
    const mod = await person("Mo", (await role("Mods", ["dashboard", "manage_users", "warn_users"])).id);
    const lead = await person("Lee", (await role("Leads", ["dashboard", "manage_users", "warn_users", "manage_roles"])).id);
    const secondOwner = await person("Ola", await ownerRoleId());
    const bot = await person("Helper", null, "bot");
    const guest = { "Content-Type": "application/json" };

    assert.equal((await warn(guest, member.id, { reason: "x" })).status, 401);
    assert.equal((await history(guest, member.id)).status, 401);
    assert.equal((await warn(member.headers, support.id, { reason: "x" })).status, 403);
    assert.equal((await history(member.headers, member.id)).status, 403);
    assert.equal((await warn(support.headers, member.id, { reason: "x" })).status, 403);
    assert.equal((await history(support.headers, member.id)).status, 403);
    const supportList = await call(support.headers, "GET", "/settings/users");
    assert.equal(supportList.status, 200);
    assert.ok(supportList.json.users.every((u) => u.warnings === null));

    assert.equal((await warn(mod.headers, member.id, { reason: "From a mod" })).status, 201);
    assert.equal((await warn(mod.headers, support.id, { reason: "x" })).status, 201);
    assert.equal((await warn(mod.headers, mod.id, { reason: "x" })).status, 400);
    assert.equal((await warn(mod.headers, bot.id, { reason: "x" })).status, 400);
    assert.equal((await warn(mod.headers, lead.id, { reason: "x" })).status, 403);
    assert.equal((await warn(mod.headers, ownerId, { reason: "x" })).status, 403);
    assert.equal((await warn(mod.headers, secondOwner.id, { reason: "x" })).status, 403);
    assert.equal((await warn(headers, ownerId, { reason: "x" })).status, 400);
    assert.equal((await warn(headers, bot.id, { reason: "x" })).status, 400);
    assert.equal((await warn(secondOwner.headers, ownerId, { reason: "x" })).status, 403);
    assert.equal((await warn(headers, secondOwner.id, { reason: "Owner to owner" })).status, 201);

    assert.equal((await warn(headers, mod.id, { reason: "Careful" })).status, 201);
    const own = (await history(mod.headers, mod.id)).json.warnings[0];
    assert.equal(own.reason, "Careful");
    assert.equal((await call(mod.headers, "DELETE", "/settings/users/" + mod.id + "/warnings/" + own.id)).status, 400);
    const robins = (await history(mod.headers, member.id)).json.warnings;
    assert.equal(robins.length, 1);
    assert.equal((await call(member.headers, "DELETE", "/settings/users/" + member.id + "/warnings/" + robins[0].id)).status, 403);
    assert.equal((await call(support.headers, "DELETE", "/settings/users/" + member.id + "/warnings/" + robins[0].id)).status, 403);
    assert.equal((await call(guest, "DELETE", "/settings/users/" + member.id + "/warnings/" + robins[0].id)).status, 401);
    assert.equal((await call(mod.headers, "DELETE", "/settings/users/" + member.id + "/warnings/" + robins[0].id)).status, 200);

    await db.query("UPDATE users SET suspended = 1 WHERE id = ?").run(mod.id);
    assert.equal((await warn(mod.headers, member.id, { reason: "x" })).status, 403);

    const owners = await db.query("SELECT permissions FROM roles WHERE key = 'owner'").get();
    assert.ok(JSON.parse(owners.permissions).includes("warn_users"));
    const staffRole = await db.query("SELECT permissions FROM roles WHERE key = 'staff'").get();
    assert.ok(!JSON.parse(staffRole.permissions).includes("warn_users"));
  `),
);

test.skipIf(database)("the history hides post titles the viewer can't see, and deleted ones", () =>
  withDatabase(`
    ${people}
    const member = await person("Robin");
    const insiders = await role("Insiders", []);
    const hidden = await db.query("INSERT INTO boards (slug, name, visibility) VALUES ('inside', 'Inside', 'roles') RETURNING id").get();
    await db.query("INSERT INTO board_view_roles (board_id, role_id) VALUES (?, ?)").run(hidden.id, insiders.id);
    const secretPost = (title) =>
      db.query("INSERT INTO posts (board_id, title, author_name, author_id) VALUES (?, ?, 'x', ?) RETURNING id").get(hidden.id, title, member.id);
    const live = await secretPost("Secret live plan");
    const gone = await secretPost("Secret gone plan");
    assert.equal((await warn(headers, member.id, { reason: "Live", postId: live.id })).status, 201);
    assert.equal((await warn(headers, member.id, { reason: "Gone", postId: gone.id })).status, 201);
    await db.query("DELETE FROM posts WHERE id = ?").run(gone.id);

    const limited = await person("Wes", (await role("Warners", ["manage_users", "warn_users"])).id);
    const seen = await history(limited.headers, member.id);
    assert.equal(seen.status, 200);
    const text = JSON.stringify(seen.json);
    assert.ok(!text.includes("Secret live plan"), text);
    assert.ok(!text.includes("Secret gone plan"), text);
    const byReason = Object.fromEntries(seen.json.warnings.map((w) => [w.reason, w.post]));
    assert.equal(byReason.Live, null);
    assert.deepEqual(byReason.Gone, { id: null, title: null, exists: false });

    const owner = Object.fromEntries((await history(headers, member.id)).json.warnings.map((w) => [w.reason, w.post]));
    assert.deepEqual(owner.Live, { id: live.id, title: "Secret live plan", exists: true });
    assert.deepEqual(owner.Gone, { id: null, title: null, exists: false });
  `),
);

test.skipIf(database)("warnings never show on profiles or to the person outside Messages", () =>
  withDatabase(`
    ${people}
    const member = await person("Robin");
    await post("Dark mode", member.id);
    assert.equal((await warn(headers, member.id, { reason: "SECRET-WARNING-TEXT" })).status, 201);
    const guest = { "Content-Type": "application/json" };
    for (const [who, path] of [
      [guest, "/profiles/" + member.id],
      [member.headers, "/profiles/" + member.id],
      [headers, "/profiles/" + member.id],
      [member.headers, "/profiles/me"],
      [member.headers, "/auth/me"],
      [guest, "/posts"],
      [headers, "/posts"],
    ]) {
      const res = await app.request("/api" + path, { headers: who });
      const text = await res.text();
      assert.ok(!text.includes("SECRET-WARNING-TEXT"), path);
      assert.ok(!/"warnings"/.test(text), path);
    }
  `),
);

test.skipIf(database)("a warning emails the person with the reason escaped", () =>
  withDatabase(`
    ${people}
    import { env } from "./apps/server/src/env";
    const sent = [];
    globalThis.fetch = async (url, options) => {
      sent.push(JSON.parse(options.body));
      return Response.json({ id: "ok" });
    };
    env.postboundApiKey = "fixture"; env.postboundFrom = "team@example.test";
    await db.exec("UPDATE workspace SET postbound_enabled = 1, site_name = 'Acme'");
    const member = await person("Robin");
    assert.equal((await warn(headers, member.id, { reason: "Stop <script>alert(1)</script> & spam" })).status, 201);
    for (let i = 0; i < 40 && sent.length === 0; i++) await Bun.sleep(25);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "robin@example.test");
    assert.equal(sent[0].subject, "You received a warning on Acme");
    assert.ok(sent[0].html.includes("Stop &lt;script&gt;alert(1)&lt;/script&gt; &amp; spam"));
    assert.ok(!sent[0].html.includes("<script>"));

    sent.length = 0;
    assert.equal((await warn(headers, member.id, { reason: "" })).status, 400);
    await Bun.sleep(150);
    assert.equal(sent.length, 0);
  `),
);
