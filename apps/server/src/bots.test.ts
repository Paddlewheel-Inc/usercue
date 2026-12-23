import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const run = test.skipIf(!process.env.TEST_DATABASE_URL);

const helpers = `
  const { staffRoleId, memberRoleId, setUserRoles } = await import("./apps/server/src/roles");
  const call = (path, method = "GET", body, extra = headers) =>
    app.request(path, { method, headers: extra, body: body === undefined ? undefined : JSON.stringify(body) });
  const staffRole = await staffRoleId();
  const makeBot = async (name, roleIds = [staffRole]) => {
    const res = await call("/api/settings/bots", "POST", { name, description: "Posts from Discord", roleIds });
    assert.equal(res.status, 201, await res.clone().text());
    const body = await res.json();
    return body.bots.find((bot) => bot.id === body.id);
  };
  const makeKey = async (botId, extra = {}) => {
    const res = await call("/api/settings/bots/" + botId + "/keys", "POST", { name: "Discord", ...extra });
    assert.equal(res.status, 201, await res.clone().text());
    return res.json();
  };
  const bearer = (key) => ({ Authorization: "Bearer " + key, "Content-Type": "application/json" });
`;

run("an owner creates a bot with a name, picture and role, and its key posts as the bot", () =>
  withDatabase(
    staffSession +
      helpers +
      `
    await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas')").run();
    const avatar = "/api/uploads/logo.png";
    const created = await call("/api/settings/bots", "POST", {
      name: "Paddlewheel", avatarUrl: avatar, description: "Relays suggestions", roleIds: [staffRole],
    });
    assert.equal(created.status, 201, await created.clone().text());
    const payload = await created.json();
    const bot = payload.bots[0];
    assert.equal(bot.name, "Paddlewheel");
    assert.equal(bot.avatarUrl, avatar);
    assert.equal(bot.description, "Relays suggestions");
    assert.equal(bot.createdBy, "Staff");
    assert.deepEqual(bot.roles.map((role) => role.name), ["Staff"]);
    assert.deepEqual(payload.limit, { used: 1, max: null });
    assert.ok(payload.roles.every((role) => role.name !== "Owner"));

    const row = await db.query("SELECT email, password_hash, email_updates, email_digest, kind FROM users WHERE id = ?").get(bot.id);
    assert.deepEqual(row, { email: null, password_hash: "", email_updates: 0, email_digest: 0, kind: "bot" });

    const key = await makeKey(bot.id, { expiry: "30d", allowedIps: ["127.0.0.1"] });
    assert.match(key.key, /^uc_/);
    assert.equal(key.allowedIps.length, 1);
    const keyOnly = await makeKey(bot.id);
    const me = await (await app.request("/api/v1/me", { headers: bearer(keyOnly.key) })).json();
    assert.equal(me.bot, true);
    assert.equal(me.name, "Paddlewheel");
    assert.ok(me.permissions.includes("dashboard"));

    const post = await app.request("/api/v1/posts", { method: "POST", headers: bearer(keyOnly.key),
      body: JSON.stringify({ board: "ideas", title: "From Discord", body: "<p>Hi</p>" }) });
    assert.equal(post.status, 201, await post.clone().text());
    const posted = await post.json();
    assert.equal(posted.authorName, "Paddlewheel");
    assert.equal(posted.authorKind, "bot");
    const list = await (await call("/api/posts?board=ideas")).json();
    assert.equal(list.find((item) => item.id === posted.id).authorKind, "bot");

    const comment = await app.request("/api/v1/posts/" + posted.id + "/comments", { method: "POST",
      headers: bearer(keyOnly.key), body: JSON.stringify({ body: "<p>Thanks</p>" }) });
    assert.equal(comment.status, 201, await comment.clone().text());
    assert.equal((await comment.json()).authorKind, "bot");
    const mine = await call("/api/posts/" + posted.id + "/comments", "POST", { body: "<p>Hello</p>" });
    assert.equal((await mine.json()).authorKind, "person");
    const detail = await (await call("/api/posts/" + posted.id)).json();
    assert.deepEqual(detail.comments.map((item) => item.authorKind), ["bot", "person"]);
    assert.equal(detail.authorKind, "bot");

    const profile = await (await call("/api/profiles/" + bot.id)).json();
    assert.equal(profile.bot, true);

    const audit = await db.query("SELECT action FROM audit_log ORDER BY id").all();
    const actions = audit.map((entry) => entry.action);
    assert.ok(actions.includes("bot.created"));
    assert.ok(actions.includes("bot.key_created"));
  `,
  ),
);

run("bots can't sign in or change their own account, keys or bots", () =>
  withDatabase(
    staffSession +
      helpers +
      `
    const bot = await makeBot("Helper");
    const { key } = await makeKey(bot.id);
    const auth = bearer(key);

    const { randomToken } = await import("./apps/server/src/middleware");
    const { sessionKey } = await import("./apps/server/src/secret");
    const sid = randomToken();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
      .run(sessionKey(sid), bot.id, Math.floor(Date.now() / 1000) + 3600);
    const viaCookie = await (await app.request("/api/auth/me", { headers: { Cookie: "sid=" + sid } })).json();
    assert.equal(viaCookie.user, null);

    await db.query("UPDATE users SET email = 'bot@example.test' WHERE id = ?").run(bot.id);
    const login = await app.request("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bot@example.test", password: "whatever-password" }) });
    assert.equal(login.status, 401);
    const forgot = await app.request("/api/auth/password/forgot", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "bot@example.test" }) });
    assert.ok(forgot.status < 500);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM password_resets").get()).n, 0);

    const rename = await app.request("/api/v1/auth/me", { method: "PATCH", headers: auth, body: JSON.stringify({ name: "Staff" }) });
    assert.equal(rename.status, 403);
    const setPassword = await app.request("/api/v1/auth/me", { method: "PATCH", headers: auth, body: JSON.stringify({ password: "a-new-password" }) });
    assert.equal(setPassword.status, 403);
    assert.equal((await db.query("SELECT password_hash FROM users WHERE id = ?").get(bot.id)).password_hash, "");
    assert.equal((await app.request("/api/v1/auth/two-factor/setup", { method: "POST", headers: auth })).status, 403);
    assert.equal((await app.request("/api/v1/settings/api-keys", { method: "POST", headers: auth,
      body: JSON.stringify({ name: "More" }) })).status, 403);
    assert.equal((await app.request("/api/v1/settings/bots", { headers: auth })).status, 403);
    assert.equal((await app.request("/api/v1/settings/bots", { method: "POST", headers: auth,
      body: JSON.stringify({ name: "Child" }) })).status, 403);
    assert.equal((await app.request("/api/v1/me", { headers: auth })).status, 200);
  `,
  ),
);

run("bots stay out of seats, staff lists, pickers, mentions and notifications", () =>
  withDatabase(
    staffSession +
      helpers +
      `
    await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas')").run();
    const bot = await makeBot("Relay");
    const { key } = await makeKey(bot.id);

    const snapshot = await (await call("/api/settings")).json();
    assert.deepEqual(snapshot.staff.map((person) => person.name), ["Staff"]);
    const seats = snapshot.plan.limits.find((limit) => limit.key === "staffSeats");
    assert.equal(seats.used, 1);
    const users = await (await call("/api/settings/users")).json();
    assert.ok(users.users.every((person) => person.id !== bot.id));
    const people = await (await call("/api/people?q=rel")).json();
    assert.deepEqual(people.people, []);
    const contributors = await (await call("/api/changelog/people")).json();
    assert.ok(JSON.stringify(contributors).includes('"Staff"'));
    assert.ok(!JSON.stringify(contributors).includes('"Relay"'));

    const created = await call("/api/posts", "POST", { board: "ideas", title: "Dark mode", body: "<p>Please</p>" });
    const post = await created.json();
    const assign = await call("/api/posts/" + post.id, "PATCH", { assigneeId: bot.id });
    assert.notEqual(assign.status, 200);
    const { isAssignableStaff } = await import("./apps/server/src/work");
    assert.equal(await isAssignableStaff(bot.id), false);

    const vote = await app.request("/api/v1/posts/" + post.id + "/vote", { method: "POST", headers: bearer(key) });
    assert.ok(vote.status < 300, await vote.clone().text());
    await db.query("INSERT INTO post_followers (post_id, user_id, following, source) VALUES (?, ?, 1, 'manual') ON CONFLICT DO NOTHING").run(post.id, bot.id);
    const { followAudienceSql } = await import("./apps/server/src/followers");
    const audience = await db.query("SELECT u.id FROM users u WHERE " + followAudienceSql("$post::int")).all({ post: post.id, viewerId: null, viewerStaff: 0 });
    assert.ok(audience.every((row) => row.id !== bot.id));

    const { onlineAmong } = await import("./apps/server/src/presence");
    await db.query("UPDATE users SET show_online = 1, last_seen_at = EXTRACT(EPOCH FROM NOW())::BIGINT WHERE id = ?").run(bot.id);
    assert.deepEqual(await onlineAmong([bot.id]), []);

    const { countWithPermission } = await import("./apps/server/src/roles");
    assert.equal(await countWithPermission("dashboard"), 1);
  `,
  ),
);

run("bot rules: no Owner role, no staff names, only your own permissions, Free allows one", () =>
  withDatabase(
    staffSession +
      helpers +
      `
    const { ownerRoleId } = await import("./apps/server/src/roles");
    const owner = await ownerRoleId();
    assert.equal((await call("/api/settings/bots", "POST", { name: "Boss", roleIds: [owner] })).status, 403);
    const copy = await call("/api/settings/bots", "POST", { name: "staff", roleIds: [] });
    assert.equal(copy.status, 409);
    assert.match((await copy.json()).error, /staff member/);

    const bot = await makeBot("Relay", []);
    assert.deepEqual(bot.roles.map((role) => role.name), ["Member"]);
    assert.equal((await call("/api/settings/bots", "POST", { name: "relay" })).status, 409);
    assert.equal((await call("/api/settings/bots/" + bot.id, "PATCH", { roleIds: [owner] })).status, 403);
    assert.equal((await call("/api/settings/users/" + bot.id, "PATCH", { suspended: true })).status, 400);
    assert.equal((await call("/api/settings/users/" + bot.id, "DELETE")).status, 400);

    const limited = await db.query("INSERT INTO roles (name, permissions) VALUES ('Bot keeper', '[\\"dashboard\\",\\"manage_bots\\"]') RETURNING id").get();
    const keeper = await db.query("INSERT INTO users (email, name, password_hash) VALUES ('keeper@example.test', 'Keeper', ?) RETURNING id")
      .get(await Bun.password.hash("keeper-password"));
    await setUserRoles(keeper.id, [limited.id]);
    const login = await app.request("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "keeper@example.test", password: "keeper-password" }) });
    assert.equal(login.status, 200, await login.clone().text());
    const keeperHeaders = { Cookie: login.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; "), "Content-Type": "application/json" };
    const asKeeper = (path, method, body) => call(path, method, body, keeperHeaders);
    const list = await (await asKeeper("/api/settings/bots")).json();
    assert.equal(list.roles.find((role) => role.name === "Staff").assignable, false);
    assert.equal((await asKeeper("/api/settings/bots", "POST", { name: "Sneaky", roleIds: [staffRole] })).status, 403);
    const ok = await asKeeper("/api/settings/bots", "POST", { name: "Plain", roleIds: [] });
    assert.equal(ok.status, 201, await ok.clone().text());
    const staffBot = await makeBot("Strong");
    assert.equal((await asKeeper("/api/settings/bots/" + staffBot.id, "DELETE")).status, 403);
    assert.equal((await asKeeper("/api/settings/bots/" + staffBot.id + "/keys", "POST", { name: "Steal" })).status, 403);

    const member = await db.query("INSERT INTO users (email, name, password_hash) VALUES ('member@example.test', 'Member', ?) RETURNING id")
      .get(await Bun.password.hash("member-password"));
    await setUserRoles(member.id, [await memberRoleId()]);
    const memberLogin = await app.request("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "member@example.test", password: "member-password" }) });
    const memberHeaders = { Cookie: memberLogin.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; "), "Content-Type": "application/json" };
    assert.equal((await call("/api/settings/bots", "GET", undefined, memberHeaders)).status, 403);
    assert.equal((await call("/api/settings/bots", "POST", { name: "Nope" }, memberHeaders)).status, 403);
    assert.equal((await app.request("/api/settings/bots")).status, 401);

    const { mkdtemp, writeFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const dir = await mkdtemp(join(tmpdir(), "bots-"));
    process.env.USERCUE_PLAN_FILE = join(dir, "plan.json");
    await writeFile(process.env.USERCUE_PLAN_FILE, '{"plan":"free"}');
    const blocked = await call("/api/settings/bots", "POST", { name: "Fourth" });
    assert.equal(blocked.status, 403);
    const body = await blocked.json();
    assert.equal(body.code, "plan_limit");
    assert.equal(body.limit, "bots");
    assert.equal(body.max, 1);
    const listed = await (await call("/api/settings/bots")).json();
    assert.deepEqual(listed.limit, { used: 3, max: 1 });
    assert.equal(listed.bots.length, 3);
    const snapshot = await (await call("/api/settings")).json();
    assert.equal(snapshot.plan.limits.find((limit) => limit.key === "bots").used, 3);

    await writeFile(process.env.USERCUE_PLAN_FILE, '{"plan":"paid"}');
    const { resetPlanCache } = await import("./apps/server/src/entitlements");
    resetPlanCache();
    assert.equal((await call("/api/settings/bots", "POST", { name: "Fourth" })).status, 201);
  `,
  ),
);

run("suspending or deleting a bot stops its keys", () =>
  withDatabase(
    staffSession +
      helpers +
      `
    const bot = await makeBot("Relay");
    const { key, id: keyId } = await makeKey(bot.id);
    const me = () => app.request("/api/v1/me", { headers: bearer(key) }).then((res) => res.status);
    assert.equal(await me(), 200);
    assert.equal((await call("/api/settings/bots/" + bot.id, "PATCH", { suspended: true })).status, 200);
    assert.equal(await me(), 403);
    assert.equal((await call("/api/settings/bots/" + bot.id, "PATCH", { suspended: false, name: "Relay 2" })).status, 200);
    assert.equal(await me(), 200);

    const second = await makeKey(bot.id);
    const revoked = await call("/api/settings/bots/" + bot.id + "/keys/" + second.id, "DELETE");
    assert.equal(revoked.status, 200);
    assert.equal((await app.request("/api/v1/me", { headers: bearer(second.key) })).status, 401);

    const deleted = await call("/api/settings/bots/" + bot.id, "DELETE");
    assert.equal(deleted.status, 200);
    assert.deepEqual((await deleted.json()).bots, []);
    assert.equal(await me(), 401);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM api_keys WHERE id = ?").get(keyId)).n, 0);
    const actions = (await db.query("SELECT action, summary FROM audit_log ORDER BY id").all()).map((row) => row.action);
    assert.ok(actions.includes("bot.updated"));
    assert.ok(actions.includes("bot.key_deleted"));
    assert.ok(actions.includes("bot.deleted"));
  `,
  ),
);

run("regenerating a bot key replaces its secret and keeps the rest", () =>
  withDatabase(
    staffSession +
      helpers +
      `
    const bot = await makeBot("Relay");
    const other = await makeBot("Other");
    const created = await makeKey(bot.id, { expiry: "30d" });
    const path = (botId) => "/api/settings/bots/" + botId + "/keys/" + created.id + "/regenerate";
    const status = async (key) => (await app.request("/api/v1/me", { headers: bearer(key) })).status;
    assert.equal((await call(path(other.id), "POST")).status, 404);
    assert.equal((await app.request("/api/v1" + path(bot.id).slice(4), { method: "POST", headers: bearer(created.key) })).status, 403);
    const guest = await call(path(bot.id), "POST", undefined, { "Content-Type": "application/json" });
    assert.ok([401, 403].includes(guest.status));
    assert.equal(await status(created.key), 200);

    const res = await call(path(bot.id), "POST");
    assert.equal(res.status, 200, await res.clone().text());
    const next = await res.json();
    assert.equal(next.id, created.id);
    assert.equal(next.expiresAt, created.expiresAt);
    assert.equal(await status(created.key), 401);
    assert.equal(await status(next.key), 200);
    const audit = await db.query("SELECT action FROM audit_log WHERE action = 'bot.key_regenerated'").all();
    assert.equal(audit.length, 1);
  `,
  ),
);
