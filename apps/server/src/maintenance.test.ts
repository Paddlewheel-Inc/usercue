import { expect, test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";
import { openDuringMaintenance } from "./maintenance";

test("only sign-in, captcha and public branding stay open during maintenance", () => {
  expect(openDuringMaintenance("POST", "/api/auth/login")).toBe(true);
  expect(openDuringMaintenance("GET", "/api/auth/me")).toBe(true);
  expect(openDuringMaintenance("GET", "/api/captcha/challenge")).toBe(true);
  expect(openDuringMaintenance("GET", "/api/customize/site")).toBe(true);
  expect(openDuringMaintenance("GET", "/api/v1/me")).toBe(true);
  expect(openDuringMaintenance("PUT", "/api/customize/css")).toBe(false);
  expect(openDuringMaintenance("GET", "/api/authors")).toBe(false);
  expect(openDuringMaintenance("GET", "/api/posts")).toBe(false);
  expect(openDuringMaintenance("POST", "/api/posts/1/vote")).toBe(false);
  expect(openDuringMaintenance("GET", "/api/v1/posts")).toBe(false);
});

const people = `
  import { setUserRoles, memberRoleId } from "./apps/server/src/roles";
  import { hashSecret, sessionKey } from "./apps/server/src/secret";
  await db.query("UPDATE workspace SET allow_guest_feedback = 1 WHERE id = 1").run();
  const account = async (permissions, password = "") => {
    const role = permissions === null
      ? await memberRoleId()
      : (await db.query("INSERT INTO roles (name,permissions) VALUES (?,?) RETURNING id")
          .get("Role " + crypto.randomUUID(), JSON.stringify(permissions))).id;
    const email = crypto.randomUUID() + "@example.test";
    const hash = password ? await Bun.password.hash(password) : "";
    const user = await db.query("INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?) RETURNING id")
      .get("Person", email, hash);
    await setUserRoles(user.id, [role]);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
      .run(sessionKey(token), user.id, Math.floor(Date.now()/1000) + 3600);
    return { id: user.id, email, headers: { Cookie: "sid=" + token, "Content-Type": "application/json" } };
  };
  const guest = { "Content-Type": "application/json", Cookie: "vid=guestvisitor0000000001" };
  const created = await app.request("/api/posts", {
    method: "POST", headers, body: JSON.stringify({ title: "Before maintenance", body: "", board: "feature-requests" })
  });
  assert.equal(created.status, 201);
  const post = await created.json();
  const setMaintenance = (h, json) =>
    app.request("/api/maintenance", { method: "PUT", headers: h, body: JSON.stringify(json) });
  const attempts = (h) => [
    () => app.request("/api/posts", { method: "POST", headers: h,
      body: JSON.stringify({ title: "During maintenance", body: "", board: "feature-requests", name: "Guest" }) }),
    () => app.request("/api/posts/" + post.id + "/vote", { method: "POST", headers: h }),
    () => app.request("/api/posts/" + post.id + "/comments", { method: "POST", headers: h,
      body: JSON.stringify({ body: "<p>Hello</p>", name: "Guest" }) }),
    () => app.request("/api/posts/" + post.id, { headers: h }),
    () => app.request("/api/posts", { headers: h }),
    () => app.request("/post/" + post.id + ".json", { headers: h }),
  ];
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "turning maintenance on needs the permission and is recorded",
  () =>
    withDatabase(
      staffSession +
        people +
        `
    const staffOnly = await account(["dashboard", "manage_settings"]);
    const member = await account(null);
    for (const h of [guest, member.headers, staffOnly.headers]) {
      assert.ok([401, 403].includes((await setMaintenance(h, { enabled: true, reason: "" })).status));
      assert.ok([401, 403].includes((await app.request("/api/maintenance", { headers: h })).status));
    }
    const refusedRole = await app.request("/api/settings/roles", { method: "POST", headers: staffOnly.headers,
      body: JSON.stringify({ name: "Sneaky", permissions: ["manage_maintenance"] }) });
    assert.equal(refusedRole.status, 403);

    const owner = await db.query("SELECT permissions FROM roles WHERE key = 'owner'").get();
    assert.ok(JSON.parse(owner.permissions).includes("manage_maintenance"));

    const tooLong = await setMaintenance(headers, { enabled: true, reason: "x".repeat(501) });
    assert.equal(tooLong.status, 400);
    const on = await setMaintenance(headers, { enabled: true, reason: "  Moving servers.  " });
    assert.equal(on.status, 200);
    const state = await on.json();
    assert.equal(state.enabled, true);
    assert.equal(state.reason, "Moving servers.");
    assert.equal(state.by.name, "Staff");
    assert.equal(typeof state.since, "number");

    assert.equal((await setMaintenance(staffOnly.headers, { enabled: false, reason: "" })).status, 503);
    assert.equal((await setMaintenance(headers, { enabled: false, reason: "" })).status, 200);
    const off = await (await app.request("/api/maintenance", { headers })).json();
    assert.deepEqual(off, { enabled: false, reason: "", since: null, by: null });

    const audit = await db.query("SELECT action FROM audit_log WHERE action LIKE 'settings.maintenance%' ORDER BY id").all();
    assert.deepEqual(audit.map((row) => row.action), ["settings.maintenance_on", "settings.maintenance_off"]);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "maintenance refuses guests and members without the permission",
  () =>
    withDatabase(
      staffSession +
        people +
        `
    const member = await account(null, "member-password-1");
    const moderator = await account(["dashboard", "manage_posts", "change_post_status"]);
    const keeper = await account(["manage_maintenance"]);
    assert.equal((await setMaintenance(headers, { enabled: true, reason: "Back at noon." })).status, 200);

    for (const h of [guest, member.headers, moderator.headers]) {
      for (const attempt of attempts(h)) {
        const res = await attempt();
        assert.equal(res.status, 503);
        assert.equal(res.headers.get("X-UserCue-State"), null);
        assert.deepEqual(await res.json(), { error: "Back at noon.", maintenance: true });
      }
    }
    for (const h of [headers, keeper.headers]) {
      for (const attempt of attempts(h)) {
        assert.notEqual((await attempt()).status, 503);
      }
    }

    const me = await (await app.request("/api/auth/me", { headers: guest })).json();
    assert.deepEqual(me.maintenance, { message: "Back at noon.", bypass: false });
    const ownerMe = await (await app.request("/api/auth/me", { headers })).json();
    assert.equal(ownerMe.maintenance.bypass, true);
    assert.equal((await app.request("/api/customize/site", { headers: guest })).status, 200);
    assert.equal((await app.request("/api/version")).status, 200);
    const updates = await (await app.request("/api/embed/updates")).json();
    assert.deepEqual(updates, { published: [] });

    const login = await app.request("/api/auth/login", { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: member.email, password: "member-password-1" }) });
    assert.equal(login.status, 200);
    const memberCookie = login.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; ");
    const signedIn = await (await app.request("/api/auth/me", { headers: { Cookie: memberCookie } })).json();
    assert.equal(signedIn.user.email, member.email);
    assert.equal(signedIn.maintenance.bypass, false);
    const logout = await app.request("/api/auth/logout", { method: "POST", headers: { Cookie: memberCookie } });
    assert.equal(logout.status, 200);

    await db.query("UPDATE workspace SET maintenance_reason = '' WHERE id = 1").run();
    const fallback = await (await app.request("/api/posts", { headers: guest })).json();
    assert.equal(fallback.error, "This site is down for maintenance. Please check back soon.");

    assert.equal((await setMaintenance(headers, { enabled: false, reason: "" })).status, 200);
    for (const h of [guest, member.headers]) {
      assert.equal((await app.request("/api/posts/" + post.id, { headers: h })).status, 200);
    }
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "api keys keep working during maintenance only when they hold the permission",
  () =>
    withDatabase(
      staffSession +
        people +
        `
    const ownerId = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;
    const addKey = db.query("INSERT INTO api_keys (user_id, name, key_hash, prefix, permissions) VALUES (?, 'Test', ?, 'uc_', ?)");
    await addKey.run(ownerId, hashSecret("uc_keeper"), '["dashboard","manage_posts","manage_maintenance"]');
    await addKey.run(ownerId, hashSecret("uc_plain"), '["dashboard","manage_posts"]');
    const bearer = (key) => ({ Authorization: "Bearer " + key, "Content-Type": "application/json" });
    assert.equal((await setMaintenance(headers, { enabled: true, reason: "" })).status, 200);

    assert.equal((await app.request("/api/v1/posts", { headers: bearer("uc_plain") })).status, 503);
    assert.equal((await app.request("/api/v1/me", { headers: bearer("uc_plain") })).status, 200);
    assert.equal((await app.request("/api/v1/posts", { headers: bearer("uc_keeper") })).status, 200);
    const write = (key) => app.request("/api/posts", { method: "POST", headers: bearer(key),
      body: JSON.stringify({ title: "From a script", body: "", board: "feature-requests" }) });
    assert.equal((await write("uc_plain")).status, 503);
    assert.equal((await write("uc_keeper")).status, 201);
  `,
    ),
);
