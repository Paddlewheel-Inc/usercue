import { expect, test } from "bun:test";
import { formatWait } from "@usercue/shared";
import { withDatabase } from "../test/database";

const setup = `
const { app } = await import("./apps/server/src/app.ts");
const { sessionKey } = await import("./apps/server/src/secret.ts");
const { initRoles, ownerRoleId, memberRoleId, staffRoleId } = await import("./apps/server/src/roles.ts");
const { exportBackup } = await import("./apps/server/src/backup.ts");
await initRoles();

const addUser = db.query("INSERT INTO users (name, email, role_id) VALUES (?, ?, ?) RETURNING id");
const addRole = db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING");
const addSession = db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)");
async function person(name, roleId, token) {
  const user = await addUser.get(name, name.toLowerCase().replace(" ", ".") + "@example.test", roleId);
  await addRole.run(user.id, roleId);
  await addSession.run(sessionKey(token), user.id, Math.floor(Date.now() / 1000) + 3600);
  return user;
}
const trusted = await db.query(
  "INSERT INTO roles (name, key, locked, permissions) VALUES ('Trusted', NULL, 0, '[\\"skip_cooldowns\\"]') RETURNING id",
).get();
await person("Olive Owner", await ownerRoleId(), "owner-token");
await person("Mia Member", await memberRoleId(), "member-token");
await person("Rae Racer", await memberRoleId(), "racer-token");
await person("Tom Trusted", trusted.id, "trusted-token");
const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
const target = await db.query(
  "INSERT INTO posts (board_id, title, body, author_name) VALUES (?, 'Target', '', 'Gus') RETURNING id",
).get(board.id);

const call = async (method, path, { token, visitor, header, ip, body } = {}) => {
  const headers = { "Content-Type": "application/json" };
  const cookies = [];
  if (token) cookies.push("sid=" + token);
  if (visitor) cookies.push("vid=" + visitor);
  if (cookies.length) headers.Cookie = cookies.join("; ");
  if (header) headers["X-Visitor-Id"] = header;
  const env = ip ? { requestIP: () => ({ address: ip, family: "IPv4", port: 1 }) } : undefined;
  const res = await app.request("/api" + path, { method, headers, body: body && JSON.stringify(body) }, env);
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json, retryAfter: res.headers.get("Retry-After") };
};
let n = 0;
const suggest = (who = {}) =>
  call("POST", "/posts", { ...who, body: { board: "ideas", title: "Idea " + ++n, body: "<p>Text</p>", name: "Gus" } });
const comment = (who = {}) =>
  call("POST", "/posts/" + target.id + "/comments", { ...who, body: { body: "<p>Hi " + ++n + "</p>", name: "Gus" } });
const settings = (body) => call("PATCH", "/community/settings", { token: "owner-token", body });
const age = (seconds) => db.query("UPDATE action_cooldowns SET last_at = last_at - ?").run(seconds);
`;

test("formats the wait in the largest whole unit, rounding up", () => {
  expect(formatWait(0)).toBe("1 second");
  expect(formatWait(1)).toBe("1 second");
  expect(formatWait(45)).toBe("45 seconds");
  expect(formatWait(61)).toBe("2 minutes");
  expect(formatWait(3599)).toBe("1 hour");
  expect(formatWait(7200)).toBe("2 hours");
  expect(formatWait(86_400)).toBe("1 day");
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a suggestion cooldown makes members wait unless their role skips it",
  () =>
    withDatabase(
      setup +
        `
    assert.equal((await suggest({ token: "member-token" })).status, 201);
    assert.equal((await suggest({ token: "member-token" })).status, 201);

    assert.equal((await call("PATCH", "/community/settings", { token: "member-token", body: { postCooldownSeconds: 0 } })).status, 403);
    assert.equal((await settings({ postCooldownSeconds: 86401 })).status, 400);
    const saved = await settings({ postCooldownSeconds: 600 });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.postCooldownSeconds, 600);
    assert.equal(saved.json.commentCooldownSeconds, 0);

    assert.equal((await suggest({ token: "member-token" })).status, 201);
    const refused = await suggest({ token: "member-token" });
    assert.equal(refused.status, 429);
    assert.equal(refused.json.error, "You can post another suggestion in 10 minutes.");
    assert.equal(refused.json.code, "cooldown");
    assert.ok(refused.json.retryAfter > 590 && refused.json.retryAfter <= 600);
    assert.equal(refused.retryAfter, String(refused.json.retryAfter));
    const posts = await db.query("SELECT COUNT(*)::int AS n FROM posts WHERE author_name = 'Mia Member'").get();
    assert.equal(posts.n, 3);

    await age(240);
    assert.match((await suggest({ token: "member-token" })).json.error, /in 6 minutes\\.$/);
    await age(361);
    assert.equal((await suggest({ token: "member-token" })).status, 201);
    assert.equal((await suggest({ token: "member-token" })).status, 429);

    for (const token of ["trusted-token", "owner-token"]) {
      assert.equal((await suggest({ token })).status, 201);
      assert.equal((await suggest({ token })).status, 201);
    }

    const race = await Promise.all([suggest({ token: "racer-token" }), suggest({ token: "racer-token" })]);
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 429]);

    assert.equal((await settings({ postCooldownSeconds: 0 })).status, 200);
    assert.equal((await suggest({ token: "member-token" })).status, 201);
    assert.equal((await suggest({ token: "member-token" })).status, 201);

    await settings({ postCooldownSeconds: 30, commentCooldownSeconds: 60 });
    const { document } = await exportBackup(false);
    assert.equal(document.settings.post_cooldown_seconds, 30);
    assert.equal(document.settings.comment_cooldown_seconds, 60);
    assert.equal("action_cooldowns" in document.tables, false);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a comment cooldown applies to suggestion and update comments",
  () =>
    withDatabase(
      setup +
        `
    assert.equal((await comment({ token: "member-token" })).status, 201);
    assert.equal((await comment({ token: "member-token" })).status, 201);

    await settings({ commentCooldownSeconds: 30 });
    assert.equal((await comment({ token: "member-token" })).status, 201);
    const refused = await comment({ token: "member-token" });
    assert.equal(refused.status, 429);
    assert.equal(refused.json.error, "You can post another comment in 30 seconds.");
    assert.equal((await db.query("SELECT comment_count FROM posts WHERE id = ?").get(target.id)).comment_count, 3);

    await db.exec("UPDATE workspace SET changelog_enabled = 1, changelog_comments = 1");
    const entry = await db.query(
      "INSERT INTO changelog_entries (title, author_name, published_at) VALUES ('Shipped', 'Olive', 1) RETURNING id",
    ).get();
    const update = await call("POST", "/changelog/" + entry.id + "/comments", { token: "member-token", body: { body: "<p>Nice</p>" } });
    assert.equal(update.status, 429);
    assert.equal(update.json.error, "You can post another comment in 30 seconds.");

    await age(31);
    assert.equal((await comment({ token: "member-token" })).status, 201);
    await age(31);
    assert.equal((await call("POST", "/changelog/" + entry.id + "/comments", { token: "member-token", body: { body: "<p>Nice</p>" } })).status, 201);
    assert.equal((await comment({ token: "member-token" })).status, 429);

    assert.equal((await comment({ token: "trusted-token" })).status, 201);
    assert.equal((await comment({ token: "trusted-token" })).status, 201);

    const race = await Promise.all([comment({ token: "racer-token" }), comment({ token: "racer-token" })]);
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 429]);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "guests are counted by network address, not by visitor id",
  () =>
    withDatabase(
      setup +
        `
    await settings({ postCooldownSeconds: 60, commentCooldownSeconds: 60 });
    const ip = "203.0.113.7";
    assert.equal((await suggest({ ip, visitor: "visitor-aaaaaaaaaaaaaaaa" })).status, 201);
    assert.equal((await suggest({ ip, visitor: "visitor-bbbbbbbbbbbbbbbb" })).status, 429);
    assert.equal((await suggest({ ip, header: "visitor-cccccccccccccccc" })).status, 429);
    assert.equal((await suggest({ ip: "198.51.100.9", header: "visitor-cccccccccccccccc" })).status, 201);

    assert.equal((await comment({ ip, header: "visitor-dddddddddddddddd" })).status, 201);
    assert.equal((await comment({ ip, header: "visitor-eeeeeeeeeeeeeeee" })).status, 429);

    const stored = await db.query("SELECT actor FROM action_cooldowns WHERE actor LIKE 'ip:%'").all();
    assert.ok(stored.length > 0);
    assert.ok(stored.every((row) => !row.actor.includes(ip)));
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff roles and staff API keys get skip cooldowns, and keys post as their owner",
  () =>
    withDatabase(
      setup +
        `
    const perms = async (id) => JSON.parse((await db.query("SELECT permissions FROM roles WHERE id = ?").get(id)).permissions);
    assert.ok((await perms(await ownerRoleId())).includes("skip_cooldowns"));
    assert.ok((await perms(await staffRoleId())).includes("skip_cooldowns"));
    assert.ok(!(await perms(await memberRoleId())).includes("skip_cooldowns"));

    const helper = await db.query(
      "INSERT INTO roles (name, permissions) VALUES ('Helper', ?) RETURNING id",
    ).get('["dashboard"]');
    const owner = await db.query("SELECT id FROM users WHERE name = 'Olive Owner'").get();
    const { hashSecret } = await import("./apps/server/src/secret.ts");
    const addKey = db.query(
      "INSERT INTO api_keys (user_id, name, key_hash, prefix, permissions) VALUES (?, ?, ?, 'uc_', ?) RETURNING id",
    );
    const staffKey = await addKey.get(owner.id, "Staff", hashSecret("uc_staffkeystaffkey"), '["dashboard"]');
    const plainKey = await addKey.get(owner.id, "Plain", hashSecret("uc_plainkeyplainkey"), "[]");
    await db.exec("DELETE FROM schema_marks WHERE key = 'skip_cooldowns_permission'");
    await initDb();
    assert.ok((await perms(helper.id)).includes("skip_cooldowns"));
    const keyPerms = async (id) => JSON.parse((await db.query("SELECT permissions FROM api_keys WHERE id = ?").get(id)).permissions);
    assert.deepEqual(await keyPerms(staffKey.id), ["dashboard", "skip_cooldowns"]);
    assert.deepEqual(await keyPerms(plainKey.id), []);

    await settings({ postCooldownSeconds: 60 });
    const viaKey = (key) => app.request("/api/v1/posts", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({ board: "ideas", title: "From a key " + ++n, body: "<p>Text</p>" }),
    }).then((res) => res.status);
    assert.equal(await viaKey("uc_plainkeyplainkey"), 201);
    assert.equal(await viaKey("uc_plainkeyplainkey"), 429);
    assert.equal(await viaKey("uc_staffkeystaffkey"), 201);
    assert.equal(await viaKey("uc_staffkeystaffkey"), 201);
  `,
    ),
);
