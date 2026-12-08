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
