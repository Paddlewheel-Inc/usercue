import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "auto-replies post once when a suggestion gets their tag",
  () =>
    withDatabase(`
    ${staffSession}
    import { sessionKey } from "./apps/server/src/secret";
    globalThis.fetch = async () => Response.json({});
    await db.exec("UPDATE workspace SET customer_tags = 1");
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas')");
    const bug = (await db.query("INSERT INTO tags (name,color) VALUES ('Bug','red') RETURNING id").get()).id;
    const other = (await db.query("INSERT INTO tags (name,color) VALUES ('Other','blue') RETURNING id").get()).id;
    const staffId = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;
    const reader = (await db.query("INSERT INTO users (name,email) VALUES ('Reader','reader@example.test') RETURNING id").get()).id;
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)").run(sessionKey(token), reader, 4102444800);
    const readerHeaders = { Cookie: "sid=" + token, "Content-Type": "application/json" };
    const call = (path, method = "GET", body, as = headers) =>
      app.request("http://localhost/api" + path, { method, headers: as, body: body && JSON.stringify(body) });

    assert.equal((await call("/auto-replies", "GET", undefined, readerHeaders)).status, 403);
    assert.equal((await call("/auto-replies", "POST", { tagId: bug, authorId: reader, body: "<p>Hi</p>" })).status, 400);
    assert.equal((await call("/auto-replies", "POST", { tagId: bug, authorId: staffId, body: "<p><script>x</script></p>" })).status, 400);
    const created = await call("/auto-replies", "POST", { tagId: bug, authorId: staffId, body: "<p>Thanks, we are <b>looking</b> into it.</p><script>alert(1)</script>" });
    assert.equal(created.status, 201);
    const list = await created.json();
    assert.equal(list.replies.length, 1);
    assert.ok(!list.replies[0].body.includes("script"));

    const replies = (post) => db.query("SELECT author_id, is_team, body FROM comments WHERE post_id = ?").all(post);
    const first = await (await call("/posts", "POST", { board: "ideas", title: "Crash", tagIds: [bug] }, readerHeaders)).json();
    const firstReplies = await replies(first.id);
    assert.equal(firstReplies.length, 1);
    assert.equal(firstReplies[0].author_id, staffId);
    assert.equal(firstReplies[0].is_team, 1);
    assert.equal((await db.query("SELECT comment_count FROM posts WHERE id = ?").get(first.id)).comment_count, 1);
    const notice = await db.query("SELECT kind FROM notifications WHERE user_id = ?").all(reader);
    assert.deepEqual(notice.map((row) => row.kind), ["comment"]);

    const second = await (await call("/posts", "POST", { board: "ideas", title: "Idea", tagIds: [other] }, readerHeaders)).json();
    assert.equal((await replies(second.id)).length, 0);
    await call("/posts/" + second.id, "PATCH", { tagIds: [other, bug] });
    await call("/posts/" + second.id, "PATCH", { tagIds: [other] });
    await call("/posts/" + second.id, "PATCH", { tagIds: [bug] });
    assert.equal((await replies(second.id)).length, 1);

    const merged = await call("/posts/" + first.id + "/merge", "POST", { targetId: second.id });
    assert.equal(merged.status, 200);
    assert.equal((await replies(second.id)).length, 1);

    await call("/auto-replies/" + list.replies[0].id, "PATCH", { enabled: false });
    const third = await (await call("/posts", "POST", { board: "ideas", title: "Off", tagIds: [bug] }, readerHeaders)).json();
    assert.equal((await replies(third.id)).length, 0);
    await call("/auto-replies/" + list.replies[0].id, "PATCH", { enabled: true });
    await call("/posts/" + third.id, "PATCH", { tagIds: [bug] });
    assert.equal((await replies(third.id)).length, 1);
    const deleted = await call("/auto-replies/" + list.replies[0].id, "DELETE");
    assert.equal((await deleted.json()).replies.length, 0);
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "auto-replies reach imported posts only when turned on",
  () =>
    withDatabase(`
    ${staffSession}
    globalThis.fetch = async () => Response.json({});
    await db.exec("UPDATE workspace SET customer_tags = 1");
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas')");
    await db.exec("INSERT INTO tags (name,color) VALUES ('Bug','red')");
    const bug = (await db.query("SELECT id FROM tags WHERE name = 'Bug'").get()).id;
    const staffId = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;
    const call = (path, method = "GET", body) =>
      app.request("http://localhost/api" + path, { method, headers, body: body && JSON.stringify(body) });
    const created = await (await call("/auto-replies", "POST", { tagId: bug, authorId: staffId, body: "<p>Thanks</p>" })).json();
    assert.equal(created.replies[0].includeImported, false);
    const row = (title) => ({ title, body: "", status: "open", board: "Ideas", authorName: "", authorEmail: "", votes: 0, createdAt: null, tags: ["Bug"] });
    const replies = (title) => db.query("SELECT c.id FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.title = ?").all(title);
    const send = (rows, importId) => call("/integrations/import/posts", "POST", { rows, importId, offset: 0 });
    assert.equal((await send([row("Old one")], "a")).status, 200);
    assert.equal((await replies("Old one")).length, 0);
    const patched = await (await call("/auto-replies/" + created.replies[0].id, "PATCH", { includeImported: true })).json();
    assert.equal(patched.replies[0].includeImported, true);
    await send([row("Old two")], "b");
    assert.equal((await replies("Old two")).length, 1);
    assert.equal((await replies("Old one")).length, 0);
    const fresh = await (await call("/posts", "POST", { board: "ideas", title: "New", tagIds: [bug] })).json();
    assert.equal((await replies("New")).length, 1);
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "auto-replies can post under a custom name without an account",
  () =>
    withDatabase(`
    ${staffSession}
    import { runAutoReplies } from "./apps/server/src/autoreplies";
    globalThis.fetch = async () => Response.json({});
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas')");
    const bug = (await db.query("INSERT INTO tags (name,color) VALUES ('Bug','red') RETURNING id").get()).id;
    const staffId = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;
    const call = (path, method = "GET", body) =>
      app.request("http://localhost/api" + path, { method, headers, body: body && JSON.stringify(body) });
    await db.exec("UPDATE workspace SET customer_tags = 1");
    const persona = { name: "Support team", avatarUrl: "/api/uploads/support.png" };

    assert.equal((await call("/auto-replies", "POST", { tagId: bug, body: "<p>Hi</p>" })).status, 400);
    const taken = await call("/auto-replies", "POST", { tagId: bug, persona: { name: "staff" }, body: "<p>Hi</p>" });
    assert.equal(taken.status, 400);
    assert.match((await taken.json()).error, /staff member has that name/);
    const remote = await call("/auto-replies", "POST", { tagId: bug, persona: { ...persona, avatarUrl: "https://example.test/a.png" }, body: "<p>Hi</p>" });
    assert.equal(remote.status, 400);

    const created = await call("/auto-replies", "POST", { tagId: bug, persona, body: "<p>Thanks</p>" });
    assert.equal(created.status, 201, await created.clone().text());
    const [reply] = (await created.json()).replies;
    assert.deepEqual(reply.author, { id: null, ...persona });
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM users").get()).n, 1);

    const post = await (await call("/posts", "POST", { board: "ideas", title: "Crash", tagIds: [bug] })).json();
    const { comments } = await (await call("/posts/" + post.id)).json();
    assert.equal(comments.length, 1);
    assert.equal(comments[0].authorName, "Support team");
    assert.equal(comments[0].authorAvatar, persona.avatarUrl);
    assert.equal(comments[0].authorId, null);
    assert.equal(comments[0].isTeam, true);
    assert.deepEqual(await runAutoReplies(post.id, "http://localhost"), []);

    const kept = await (await call("/auto-replies/" + reply.id, "PATCH", { enabled: false })).json();
    assert.deepEqual(kept.replies[0].author, { id: null, ...persona });
    const backup = await (await call("/backup")).json();
    assert.equal(backup.tables.auto_replies[0].persona_name, "Support team");
    assert.equal(backup.tables.comments[0].author_avatar, persona.avatarUrl);
    const swapped = await (await call("/auto-replies/" + reply.id, "PATCH", { authorId: staffId })).json();
    assert.equal(swapped.replies[0].author.id, staffId);
    const back = await (await call("/auto-replies/" + reply.id, "PATCH", { persona })).json();
    assert.equal(back.replies[0].author.id, null);
  `),
  30000,
);
