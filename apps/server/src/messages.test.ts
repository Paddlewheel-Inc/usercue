import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff message people privately and can tell authors why a post was removed",
  () =>
    withDatabase(`
    ${staffSession}
    import { sessionKey } from "./apps/server/src/secret";
    const person = await db.query("INSERT INTO users (name, email) VALUES ('Robin', 'robin@example.test') RETURNING id").get();
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), person.id, 4102444800);
    const robin = { Cookie: "sid=" + token, "Content-Type": "application/json" };
    const staffId = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;
    const call = async (who, method, path, body) => {
      const res = await app.request("/api" + path, { method, headers: who, body: body && JSON.stringify(body) });
      return { status: res.status, json: await res.json() };
    };
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const post = (title, author) =>
      db.query("INSERT INTO posts (board_id, title, author_name, author_id) VALUES (?, ?, 'x', ?) RETURNING id").get(board.id, title, author);

    const empty = await call(robin, "GET", "/messages");
    assert.deepEqual([empty.json.messages, empty.json.unread, empty.json.canSend], [[], 0, false]);
    assert.equal((await call(robin, "POST", "/messages", { userId: staffId, body: "hi" })).status, 403);
    assert.equal((await call({}, "GET", "/messages")).status, 401);

    const dark = await post("Dark mode", person.id);
    const sent = await call(headers, "POST", "/messages", {
      userId: person.id, subject: "About your idea", body: "Thanks!\\nWe're on it.", postId: dark.id,
    });
    assert.equal(sent.status, 201);
    assert.equal((await call(headers, "POST", "/messages", { userId: staffId, body: "me" })).status, 400);
    assert.equal((await call(headers, "POST", "/messages", { userId: 99999, body: "x" })).status, 404);
    assert.equal((await call(headers, "POST", "/messages", { userId: person.id, body: "   " })).status, 400);

    const inbox = await call(robin, "GET", "/messages");
    assert.equal(inbox.json.unread, 1);
    const [first] = inbox.json.messages;
    assert.equal(first.subject, "About your idea");
    assert.equal(first.body, "Thanks!\\nWe're on it.");
    assert.equal(first.senderName, "Staff");
    assert.deepEqual(first.post, { id: dark.id, title: "Dark mode", exists: true });
    const notice = await db.query("SELECT kind, title, path FROM notifications WHERE user_id = ?").get(person.id);
    assert.deepEqual(notice, { kind: "message", title: "About your idea", path: "/messages#message-" + first.id });
    assert.equal((await call(robin, "GET", "/auth/me")).json.unreadMessages, 1);

    await call(robin, "POST", "/messages/read");
    assert.equal((await call(robin, "GET", "/messages")).json.unread, 0);

    const spam = await post("Buy now", person.id);
    const removed = await call(headers, "DELETE", "/posts/" + spam.id + "?reason=" + encodeURIComponent("This looks like spam."));
    assert.deepEqual(removed.json, { ok: true, messaged: true });
    const quiet = await post("Duplicate", person.id);
    assert.deepEqual((await call(headers, "DELETE", "/posts/" + quiet.id)).json, { ok: true, messaged: false });
    const own = await post("Staff idea", staffId);
    assert.deepEqual((await call(headers, "DELETE", "/posts/" + own.id + "?reason=x")).json, { ok: true, messaged: false });

    const after = await call(robin, "GET", "/messages");
    assert.equal(after.json.messages.length, 2);
    const removal = after.json.messages[0];
    assert.equal(removal.kind, "removal");
    assert.equal(removal.subject, "Your suggestion “Buy now” was removed");
    assert.equal(removal.body, "This looks like spam.");
    assert.deepEqual(removal.post, { id: spam.id, title: "Buy now", exists: false });

    assert.equal((await call(headers, "DELETE", "/messages/" + removal.id)).status, 404);
    assert.equal((await call(robin, "DELETE", "/messages/" + removal.id)).status, 200);
    assert.equal((await call(robin, "GET", "/messages")).json.messages.length, 1);

    // A post the recipient can't see isn't linked, and one hidden later stops showing.
    const secret = await post("Secret plan", staffId);
    await db.query("UPDATE posts SET visibility = 'roles' WHERE id = ?").run(secret.id);
    assert.equal((await call(headers, "POST", "/messages", { userId: person.id, body: "fyi", postId: secret.id })).status, 201);
    const latest = (await call(robin, "GET", "/messages")).json.messages[0];
    assert.deepEqual([latest.body, latest.post], ["fyi", null]);
    await db.query("UPDATE posts SET visibility = 'roles' WHERE id = ?").run(dark.id);
    const older = (await call(robin, "GET", "/messages")).json.messages.find((m) => m.subject === "About your idea");
    assert.equal(older.post, null);

    // Someone who can message but can't see a post can't attach it.
    const mods = await db.query("INSERT INTO roles (name, permissions) VALUES ('Mods', ?) RETURNING id").get(JSON.stringify(["delete_posts"]));
    const mod = await db.query("INSERT INTO users (name, email, role_id) VALUES ('Mod', 'mod@example.test', ?) RETURNING id").get(mods.id);
    await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(mod.id, mods.id);
    const modToken = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(modToken), mod.id, 4102444800);
    const modHeaders = { Cookie: "sid=" + modToken, "Content-Type": "application/json" };
    assert.equal((await call(modHeaders, "POST", "/messages", { userId: person.id, body: "x", postId: secret.id })).status, 404);
    assert.equal((await call(modHeaders, "POST", "/messages", { userId: person.id, body: "x" })).status, 201);

    const audit = await db.query("SELECT summary FROM audit_log WHERE action = 'message.sent'").all();
    assert.deepEqual(audit.map((row) => row.summary), ["Messaged Robin", "Messaged Robin", "Messaged Robin"]);
  `),
  30000,
);
