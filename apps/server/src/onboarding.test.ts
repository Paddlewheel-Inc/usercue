import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a new workspace starts with welcome steps and the visitor guide",
  () =>
    withDatabase(`
    ${staffSession}
    import { memberRoleId, ownerRoleId, setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    const me = async (who) => (await (await app.request("/api/auth/me", { headers: who })).json());
    const before = await me(headers);
    assert.equal(before.onboarding, true);
    assert.equal(before.visitorGuide, true);
    assert.equal((await me({})).onboarding, false);
    assert.equal((await me({})).visitorGuide, true);

    const user = await db.query("INSERT INTO users (name, email) VALUES ('Mo', 'mo@example.test') RETURNING id").get();
    await setUserRoles(user.id, [await memberRoleId()]);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), user.id, 4102444800);
    const member = { Cookie: "sid=" + token, "Content-Type": "application/json" };
    assert.equal((await me(member)).onboarding, false);
    assert.equal((await app.request("/api/onboarding/done", { method: "POST", headers: member })).status, 403);

    const admin = await db.query("INSERT INTO users (name, email) VALUES ('Ada', 'ada@example.test') RETURNING id").get();
    await setUserRoles(admin.id, [await ownerRoleId()]);
    const adminToken = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(adminToken), admin.id, 4102444800);
    assert.equal((await me({ Cookie: "sid=" + adminToken })).onboarding, false);

    assert.equal((await app.request("/api/onboarding/done", { method: "POST", headers })).status, 200);
    assert.equal((await me(headers)).onboarding, false);

    const saved = await app.request("/api/community/settings", {
      method: "PATCH", headers, body: JSON.stringify({ visitorGuide: false }),
    });
    assert.equal((await saved.json()).visitorGuide, false);
    assert.equal((await me({})).visitorGuide, false);
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the welcome steps can brand, protect, share, and staff a new workspace",
  () =>
    withDatabase(`
    ${staffSession}
    const call = async (method, path, body) => {
      const res = await app.request("/api" + path, { method, headers, body: body && JSON.stringify(body) });
      return { status: res.status, json: await res.json() };
    };

    const start = (await call("GET", "/settings")).json;
    assert.equal(start.captcha.configured, true);
    assert.equal(start.captcha.provider, "altcha");
    assert.deepEqual(start.captcha.actions, { posts: false, comments: false, login: false, setup: false });

    const branded = await call("PATCH", "/settings/branding", {
      siteName: "Acme", siteDescription: "Ideas", logoUrl: "/api/uploads/logo.png", accent: "teal",
    });
    assert.equal(branded.status, 200);
    assert.equal(branded.json.accent, "teal");
    assert.equal(branded.json.logoUrl, "/api/uploads/logo.png");
    assert.equal((await call("PATCH", "/settings/branding", { siteName: "Acme", siteDescription: "Ideas", logoUrl: "" })).json.logoUrl, null);

    const access = await call("PATCH", "/settings", {
      allowGuestFeedback: false, changelogEnabled: true,
      captchaPosts: true, captchaComments: true, captchaLogin: true,
    });
    assert.equal(access.status, 200);
    const after = (await call("GET", "/settings")).json;
    assert.equal(after.allowGuestFeedback, false);
    assert.deepEqual(after.captcha.actions, { posts: true, comments: true, login: true, setup: false });

    const boards = (await call("GET", "/boards")).json;
    assert.deepEqual(boards.map((board) => board.visibility), ["public"]);
    const shared = await call("PUT", "/boards/" + boards[0].slug + "/visibility", { visibility: "members", roleIds: [] });
    assert.equal(shared.status, 200);
    const guest = await (await app.request("/api/boards")).json();
    assert.equal(guest.length, 0);

    const invited = await call("POST", "/settings/invites", { email: "sam@example.test" });
    assert.equal(invited.status, 200, JSON.stringify(invited.json));
    assert.ok(invited.json.url.includes("/join/") || invited.json.url.includes("token"), invited.json.url);
    assert.equal(invited.json.emailSent, false);
    assert.equal(invited.json.emailing, false);

    await db.query("UPDATE workspace SET smtp_host = '127.0.0.1', smtp_port = 9, smtp_from = 'team@example.test', smtp_enabled = 1").run();
    const emailed = await call("POST", "/settings/invites", { email: "kai@example.test" });
    assert.equal(emailed.status, 200, JSON.stringify(emailed.json));
    assert.equal(emailed.json.emailing, true);

    const { setEnabledKinds } = await import("./apps/server/src/mailpolicy");
    await setEnabledKinds({ invite: false });
    assert.equal((await call("POST", "/settings/invites", { email: "lee@example.test" })).json.emailing, false);
  `),
  30000,
);
