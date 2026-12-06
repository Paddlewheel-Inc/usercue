import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "owner changes require an active owner and preserve workspace access",
  () =>
    withDatabase(
      staffSession +
        `
    import { ownerRoleId, setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    const owner = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    const createAccount = async (name, role) => {
      const user = await db.query("INSERT INTO users (name) VALUES (?) RETURNING id").get(name);
      await setUserRoles(user.id, [role]);
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
        .run(sessionKey(token), user.id, Math.floor(Date.now()/1000) + 3600);
      return {id:user.id, headers: { Cookie: "sid=" + token, "Content-Type":"application/json" }};
    };
    const second = await createAccount("Second owner", await ownerRoleId());
    const role = await db.query("INSERT INTO roles (name,permissions) VALUES (?,?) RETURNING id")
      .get("Account manager", JSON.stringify(["manage_users","manage_staff","manage_roles"]));
    const manager = await createAccount("Account manager", role.id);
    const suspend = (id, headers) => app.request("/api/settings/users/" + id, {
      method: "PATCH", headers, body: JSON.stringify({ suspended: true })
    });
    assert.equal((await suspend(owner.id, manager.headers)).status, 403);
    for (const path of ["staff", "users"]) {
      const response = await app.request("/api/settings/" + path + "/" + owner.id, {
        method: "DELETE", headers: manager.headers
      });
      assert.equal(response.status, 403);
    }
    const results = await Promise.all([suspend(second.id, headers), suspend(owner.id, second.headers)]);
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    const remaining = await db.query("SELECT id FROM users WHERE suspended = 0 AND id IN (?,?)").all(owner.id,second.id);
    assert.equal(remaining.length, 1);
  `,
    ),
);
