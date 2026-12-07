import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "other owners cannot change the primary owner, who can hand over the role",
  () =>
    withDatabase(
      staffSession +
        `
    import { ownerRoleId, staffRoleId, setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    const primary = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    const createAccount = async (name, role) => {
      const user = await db.query("INSERT INTO users (name) VALUES (?) RETURNING id").get(name);
      await setUserRoles(user.id, [role]);
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
        .run(sessionKey(token), user.id, Math.floor(Date.now()/1000) + 3600);
      return {id:user.id, headers: { Cookie: "sid=" + token, "Content-Type":"application/json" }};
    };
    const second = await createAccount("Second owner", await ownerRoleId());
    const info = await (await app.request("/api/security", { headers })).json();
    assert.equal(info.primaryOwnerId, primary.id);
    assert.equal(info.isPrimaryOwner, true);
    const patch = (id, h, body) => app.request("/api/settings/users/" + id, {
      method: "PATCH", headers: h, body: JSON.stringify(body)
    });
    assert.equal((await patch(primary.id, second.headers, { roleIds: [await staffRoleId()] })).status, 403);
    assert.equal((await patch(primary.id, second.headers, { suspended: true })).status, 403);
    for (const path of ["users", "staff"]) {
      const res = await app.request("/api/settings/" + path + "/" + primary.id, { method: "DELETE", headers: second.headers });
      assert.equal(res.status, 403);
    }
    const steal = await app.request("/api/security/primary-owner", {
      method: "POST", headers: second.headers, body: JSON.stringify({ userId: second.id })
    });
    assert.equal(steal.status, 403);
    const stealOther = await app.request("/api/security/primary-owner", {
      method: "POST", headers: second.headers, body: JSON.stringify({ userId: primary.id })
    });
    assert.equal(stealOther.status, 403);
    const staffer = await createAccount("Staffer", await staffRoleId());
    const toStaff = await app.request("/api/security/primary-owner", {
      method: "POST", headers, body: JSON.stringify({ userId: staffer.id })
    });
    assert.equal(toStaff.status, 400);
    const handover = await app.request("/api/security/primary-owner", {
      method: "POST", headers, body: JSON.stringify({ userId: second.id })
    });
    assert.equal(handover.status, 200);
    assert.equal((await handover.json()).primaryOwnerId, second.id);
    assert.equal((await patch(second.id, headers, { suspended: true })).status, 403);
    assert.equal((await patch(primary.id, second.headers, { suspended: true })).status, 200);
  `,
    ),
);
