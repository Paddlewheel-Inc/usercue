import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "api keys list, count, create, and resolve reports with the app permissions",
  () =>
    withDatabase(`
    ${staffSession}
    import { hashSecret } from "./apps/server/src/secret";
    const owner = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    const addKey = db.query("INSERT INTO api_keys (user_id, name, key_hash, prefix, permissions) VALUES (?, 'Test', ?, 'uc_', ?)");
    await addKey.run(owner.id, hashSecret("uc_mod"), '["dashboard","manage_posts"]');
    await addKey.run(owner.id, hashSecret("uc_delete"), '["dashboard","manage_posts","delete_posts"]');
    await addKey.run(owner.id, hashSecret("uc_users"), '["dashboard","manage_posts","manage_users"]');
    await addKey.run(owner.id, hashSecret("uc_plain"), '["dashboard"]');
    const send = (key, method, path, body) => app.request("http://localhost/api/v1" + path, {
      method,
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas')");
    const board = await db.query("SELECT id FROM boards WHERE slug = 'ideas'").get();
    const member = await db.query("INSERT INTO users (name,email) VALUES ('Mallory','m@example.test') RETURNING id").get();
    const otherOwner = await db.query("INSERT INTO users (name,email) VALUES ('Olive','o@example.test') RETURNING id").get();
    const ownerRole = await db.query("SELECT id FROM roles WHERE key = 'owner'").get();
    await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(otherOwner.id, ownerRole.id);
    const addPost = db.query("INSERT INTO posts (board_id, title, author_name, author_id) VALUES (?, ?, ?, ?) RETURNING id");
    const spam = await addPost.get(board.id, "Buy now", "Mallory", member.id);
    const rude = await addPost.get(board.id, "Rude", "Mallory", member.id);
    const ownerPost = await addPost.get(board.id, "Owner idea", "Olive", otherOwner.id);
    const guestPost = await addPost.get(board.id, "Guest idea", "Guest", null);

    assert.equal((await send("uc_plain", "GET", "/reports")).status, 403);
    assert.equal((await send("uc_plain", "GET", "/reports/count")).status, 403);
    for (const post of [spam, rude, ownerPost, guestPost]) {
      const made = await send("uc_plain", "POST", "/reports", { postId: post.id, reason: "spam", details: "via api" });
      assert.equal(made.status, 201, await made.clone().text());
    }
    assert.equal((await send("uc_plain", "POST", "/reports", { postId: spam.id, reason: "spam" })).status, 409);
    assert.equal((await send("uc_plain", "POST", "/reports", { postId: 999999, reason: "spam" })).status, 404);

    assert.deepEqual(await (await send("uc_mod", "GET", "/reports/count")).json(), { open: 4 });
    const listed = await (await send("uc_mod", "GET", "/reports")).json();
    assert.equal(listed.length, 4);
    assert.equal(listed.find((r) => r.postId === spam.id).entries[0].details, "via api");

    assert.equal((await send("uc_mod", "POST", "/reports/resolve", { postId: spam.id, action: "delete" })).status, 403);
    assert.equal((await send("uc_mod", "POST", "/reports/resolve", { postId: rude.id, action: "suspend" })).status, 403);
    assert.equal((await send("uc_plain", "POST", "/reports/resolve", { postId: rude.id, action: "dismiss" })).status, 403);

    const dismissed = await send("uc_mod", "POST", "/reports/resolve", { postId: guestPost.id, action: "dismiss" });
    assert.deepEqual(await dismissed.json(), { ok: true, resolved: 1 });
    assert.equal((await send("uc_users", "POST", "/reports/resolve", { postId: ownerPost.id, action: "suspend" })).status, 403);
    assert.equal((await db.query("SELECT suspended FROM users WHERE id = ?").get(otherOwner.id)).suspended, 0);

    const suspended = await send("uc_users", "POST", "/reports/resolve", { postId: rude.id, action: "suspend" });
    assert.equal(suspended.status, 200, await suspended.clone().text());
    assert.equal((await db.query("SELECT suspended FROM users WHERE id = ?").get(member.id)).suspended, 1);
    const audit = await db.query("SELECT summary FROM audit_log WHERE action = 'user.updated'").all();
    assert.ok(audit.some((row) => row.summary.includes("Mallory")));

    assert.equal((await send("uc_delete", "POST", "/reports/resolve", { postId: spam.id, action: "delete" })).status, 200);
    assert.equal(await db.query("SELECT id FROM posts WHERE id = ?").get(spam.id), undefined);
    assert.deepEqual(await (await send("uc_mod", "GET", "/reports/count")).json(), { open: 1 });
  `),
);
