import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "reset links are single use, expire, sign out sessions, and respect owner rules",
  () =>
    withDatabase(
      staffSession +
        `
    import { staffRoleId, setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    import { createResetToken } from "./apps/server/src/password-reset";
    const json = { "Content-Type": "application/json" };
    const createAccount = async (email, roleId, perms) => {
      const hash = await Bun.password.hash("old-password");
      const user = await db.query("INSERT INTO users (name,email,password_hash) VALUES (?,?,?) RETURNING id").get(email, email, hash);
      let role = roleId;
      if (!role) role = (await db.query("INSERT INTO roles (name,permissions) VALUES (?,?) RETURNING id").get("R " + email, JSON.stringify(perms))).id;
      await setUserRoles(user.id, [role]);
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
        .run(sessionKey(token), user.id, Math.floor(Date.now()/1000) + 3600);
      return { id: user.id, headers: { Cookie: "sid=" + token, ...json } };
    };
    const staff = await createAccount("staffer@example.test", await staffRoleId());
    const link = await app.request("/api/security/users/" + staff.id + "/reset-link", { method: "POST", headers });
    assert.equal(link.status, 200);
    const body = await link.json();
    assert.equal(body.emailed, false);
    const token = body.url.split("/reset-password/")[1];
    const stored = await db.query("SELECT token_hash FROM password_resets WHERE user_id = ?").get(staff.id);
    assert.notEqual(stored.token_hash, token);
    assert.equal((await app.request("/api/auth/password/reset/" + token)).status, 200);
    const reset = (t, password) => app.request("/api/auth/password/reset/" + t, {
      method: "POST", headers: json, body: JSON.stringify({ password })
    });
    assert.equal((await reset(token, "brand-new-password")).status, 200);
    assert.equal((await reset(token, "another-password")).status, 404);
    const sessions = await db.query("SELECT COUNT(*)::int AS n FROM sessions WHERE user_id = ?").get(staff.id);
    assert.equal(sessions.n, 0);
    const login = await app.request("/api/auth/login", {
      method: "POST", headers: json, body: JSON.stringify({ email: "staffer@example.test", password: "brand-new-password" })
    });
    assert.equal(login.status, 200);

    const expired = await createResetToken(staff.id, null);
    await db.exec("UPDATE password_resets SET expires_at = 1");
    assert.equal((await reset(expired, "brand-new-password")).status, 404);

    const manager = await createAccount("manager@example.test", null, ["manage_users","manage_staff"]);
    const owner = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    assert.equal((await app.request("/api/security/users/" + owner.id + "/reset-link", { method: "POST", headers: manager.headers })).status, 403);
    const fresh = await createAccount("member@example.test", null, []);
    assert.equal((await app.request("/api/security/users/" + owner.id + "/reset-link", { method: "POST", headers: fresh.headers })).status, 403);

    const forgot = async (email) => (await app.request("/api/auth/password/forgot", {
      method: "POST", headers: json, body: JSON.stringify({ email })
    })).json();
    assert.deepEqual(await forgot("nobody@example.test"), await forgot("staffer@example.test"));

    assert.equal((await app.request("/api/security", { method: "PATCH", headers: manager.headers, body: JSON.stringify({ staffResetNeedsOwner: true }) })).status, 403);
    assert.equal((await app.request("/api/security", { method: "PATCH", headers, body: JSON.stringify({ staffResetNeedsOwner: true }) })).status, 200);
    const selfService = await createResetToken(staff.id, null);
    assert.equal((await app.request("/api/auth/password/reset/" + selfService)).status, 404);
    const byOwner = await createResetToken(staff.id, owner.id);
    assert.equal((await app.request("/api/auth/password/reset/" + byOwner)).status, 200);
    const member = await createResetToken(fresh.id, null);
    assert.equal((await app.request("/api/auth/password/reset/" + member)).status, 200);
  `,
    ),
);
