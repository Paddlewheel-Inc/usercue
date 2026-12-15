import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const accounts = `
  import { memberRoleId, ownerRoleId, setUserRoles } from "./apps/server/src/roles";
  import { sessionKey } from "./apps/server/src/secret";
  const json = { "Content-Type": "application/json" };
  const now = () => Math.floor(Date.now() / 1000);
  const remove = (h) => app.request("/api/auth/account", { method: "DELETE", headers: h });
  const confirm = (h, body) => app.request("/api/auth/confirm", { method: "POST", headers: h, body: JSON.stringify(body) });
  async function createAccount(name, { roleId, passwordHash = "", signedInAt = now(), source = "" } = {}) {
    const user = await db.query("INSERT INTO users (name,email,password_hash) VALUES (?,?,?) RETURNING id")
      .get(name, name.toLowerCase() + "@example.test", passwordHash);
    await setUserRoles(user.id, [roleId ?? (await memberRoleId())]);
    const session = await openSession(user.id, { signedInAt, source });
    return { id: user.id, ...session };
  }
  async function openSession(userId, { signedInAt = now(), source = "" } = {}) {
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at,source,created_at) VALUES (?,?,?,?,?)")
      .run(sessionKey(token), userId, now() + 3600, source, signedInAt);
    return { token, headers: { ...json, Cookie: "sid=" + token } };
  }
  const exists = async (id) => Boolean(await db.query("SELECT 1 AS found FROM users WHERE id = ?").get(id));
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "people can delete their own account after a fresh sign-in or an identity check",
  () =>
    withDatabase(
      staffSession +
        accounts +
        `
    assert.equal((await remove(json)).status, 401);

    const board = await db.query("SELECT id FROM boards LIMIT 1").get();
    const stale = await createAccount("Callum", { signedInAt: now() - 3600 });
    const post = await db.query("INSERT INTO posts (board_id,title,author_name,author_id) VALUES (?,'Dark mode','Callum',?) RETURNING id").get(board.id, stale.id);
    await db.query("INSERT INTO comments (post_id,author_name,body,author_id) VALUES (?,'Callum','Please',?)").run(post.id, stale.id);
    await db.query("INSERT INTO votes (post_id,voter_id,user_id) VALUES (?,?,?)").run(post.id, "user-" + stale.id, stale.id);

    const old = await remove(stale.headers);
    assert.equal(old.status, 403, "an old session without a password has to sign in again");
    assert.equal((await old.json()).code, "reauth_required");
    assert.equal((await confirm(stale.headers, {})).status, 200);
    assert.equal((await remove(stale.headers)).status, 403, "an empty confirm doesn't count as a check");

    const fresh = await openSession(stale.id);
    const deleted = await remove(fresh.headers);
    assert.equal(deleted.status, 200);
    assert.ok(deleted.headers.getSetCookie().some((v) => v.startsWith("sid=;")), "the cookie is cleared");
    assert.equal(await exists(stale.id), false);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM sessions WHERE id IN (?, ?)").get(sessionKey(stale.token), sessionKey(fresh.token))).n, 0);
    const kept = await db.query("SELECT author_name, author_id FROM posts WHERE id = ?").get(post.id);
    assert.deepEqual(kept, { author_name: "Deleted user", author_id: null });
    assert.equal((await db.query("SELECT author_name FROM comments WHERE post_id = ?").get(post.id)).author_name, "Deleted user");
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM votes WHERE post_id = ?").get(post.id)).n, 1);
    const audit = await db.query("SELECT actor_id, actor_name, action FROM audit_log WHERE action = 'user.self_deleted'").get();
    assert.deepEqual(audit, { actor_id: null, actor_name: "Callum", action: "user.self_deleted" });
    const me = await (await app.request("/api/auth/me", { headers: fresh.headers })).json();
    assert.equal(me.user, null);

    const secret = crypto.randomUUID();
    const withPassword = await createAccount("Pat", { passwordHash: await Bun.password.hash(secret), signedInAt: now() - 3600 });
    const asked = await remove(withPassword.headers);
    assert.equal(asked.status, 403);
    assert.deepEqual(await asked.json(), { error: "Confirm it's you to continue.", code: "confirm_required", method: "password" });
    assert.equal((await confirm(withPassword.headers, { password: "wrong-password" })).status, 400);
    assert.equal((await remove(withPassword.headers)).status, 403);
    assert.equal((await confirm(withPassword.headers, { password: secret })).status, 200);
    assert.equal((await remove(withPassword.headers)).status, 200);
    assert.equal(await exists(withPassword.id), false);

    const app_ = await createAccount("Linked", { source: "app" });
    const embedded = await remove(app_.headers);
    assert.equal(embedded.status, 403, "an app sign-in session can't delete the account");
    assert.equal(await exists(app_.id), true);
    `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "owners can't leave the workspace without an active owner",
  () =>
    withDatabase(
      staffSession +
        accounts +
        `
    const primary = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    const refused = await remove(headers);
    assert.equal(refused.status, 400);
    assert.match((await refused.json()).error, /primary owner/);
    assert.equal(await exists(primary.id), true);

    const ownerRole = await ownerRoleId();
    const second = await createAccount("Second", { roleId: ownerRole });
    assert.equal((await remove(second.headers)).status, 200, "a co-owner can leave while the primary owner is active");

    await db.query("UPDATE users SET suspended = 1 WHERE id = ?").run(primary.id);
    const only = await createAccount("Only", { roleId: ownerRole });
    const last = await remove(only.headers);
    assert.equal(last.status, 400);
    assert.match((await last.json()).error, /only active owner/);
    assert.equal(await exists(only.id), true);

    const other = await createAccount("Other", { roleId: ownerRole });
    const both = await Promise.all([remove(only.headers), remove(other.headers)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 400], "two owners leaving at once leave one behind");
    const remaining = await db.query(
      "SELECT COUNT(*)::int AS n FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE r.key = 'owner' AND u.suspended = 0",
    ).get();
    assert.equal(remaining.n, 1);
    `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)("deleting an account emails the address it had", () =>
  withDatabase(
    staffSession +
      accounts +
      `
    import { env } from "./apps/server/src/env";
    const sent = [];
    globalThis.fetch = async (url, options) => {
      sent.push(JSON.parse(options.body));
      return Response.json({ id: "ok" });
    };
    env.postboundApiKey = "fixture"; env.postboundFrom = "team@example.test";
    await db.exec("UPDATE workspace SET postbound_enabled = 1, site_name = 'Acme & <b>Co</b>'");

    const member = await createAccount("Mia");
    assert.equal((await remove(member.headers)).status, 200);
    for (let i = 0; i < 20 && sent.length === 0; i++) await Bun.sleep(25);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "mia@example.test");
    assert.equal(sent[0].subject, "Your Acme & <b>Co</b> account was deleted");
    assert.ok(sent[0].html.includes("Acme &amp; &lt;b&gt;Co&lt;/b&gt;"));
    assert.ok(!sent[0].html.includes("<b>Co"));

    sent.length = 0;
    const refused = await remove(headers);
    assert.equal(refused.status, 400);
    await Bun.sleep(150);
    assert.equal(sent.length, 0, "a refused deletion sends nothing");
    `,
  ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "an owner leaving waits for a staff change to the owners that is already under way",
  () =>
    withDatabase(
      staffSession +
        accounts +
        `
    const primary = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    await db.query("UPDATE users SET suspended = 1 WHERE id = ?").run(primary.id);
    const ownerRole = await ownerRoleId();
    const first = await createAccount("First", { roleId: ownerRole });
    const second = await createAccount("Second", { roleId: ownerRole });

    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let locked;
    const lockTaken = new Promise((resolve) => { locked = resolve; });
    const staffChange = db.transaction(async () => {
      await db.query("SELECT id FROM roles WHERE key = 'owner' FOR NO KEY UPDATE").get();
      locked();
      await gate;
      await db.query("UPDATE users SET suspended = 1 WHERE id = ?").run(first.id);
    });
    await lockTaken;
    const leaving = remove(second.headers);
    await Bun.sleep(300);
    release();
    await staffChange;
    const res = await leaving;
    assert.equal(res.status, 400, "the delete sees the suspension and keeps the last owner");
    assert.equal(await exists(second.id), true);
    `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "confirming in the widget doesn't mark a different person's browser session",
  () =>
    withDatabase(
      staffSession +
        accounts +
        `
    const secret = crypto.randomUUID();
    const widgetUser = await createAccount("Widget", { passwordHash: await Bun.password.hash(secret) });
    const embedToken = "e".repeat(48);
    await db.query("INSERT INTO sessions (id,user_id,expires_at,source,created_at) VALUES (?,?,?,'embed',?)")
      .run(sessionKey(embedToken), widgetUser.id, now() + 3600, now());
    const browser = await createAccount("Browser", { passwordHash: await Bun.password.hash(crypto.randomUUID()), signedInAt: now() - 3600 });
    const mixed = { ...browser.headers, "x-embed-session": embedToken };
    assert.equal((await confirm(mixed, { password: secret })).status, 200);
    const row = await db.query("SELECT identity_checked_at, confirmed_at FROM sessions WHERE id = ?").get(sessionKey(browser.token));
    assert.equal(Number(row.identity_checked_at), 0);
    assert.equal(Number(row.confirmed_at), 0);
    assert.equal((await remove(browser.headers)).status, 403);
    assert.equal(await exists(browser.id), true);
    `,
    ),
);
