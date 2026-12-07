import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "owner approval holds staff invites and dashboard roles from non-owners",
  () =>
    withDatabase(
      staffSession +
        `
    import { memberRoleId, staffRoleId, setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    const createAccount = async (name, roleId) => {
      const user = await db.query("INSERT INTO users (name,email) VALUES (?,?) RETURNING id").get(name, name.toLowerCase() + "@example.test");
      await setUserRoles(user.id, [roleId]);
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
        .run(sessionKey(token), user.id, Math.floor(Date.now()/1000) + 3600);
      return { id: user.id, headers: { Cookie: "sid=" + token, "Content-Type": "application/json" } };
    };
    const allPerms = JSON.parse((await db.query("SELECT permissions FROM roles WHERE key = 'owner'").get()).permissions);
    const adminRole = await db.query("INSERT INTO roles (name,permissions) VALUES (?,?) RETURNING id")
      .get("Admin", JSON.stringify(allPerms));
    const admin = await createAccount("Admin", adminRole.id);
    const member = await createAccount("Member", await memberRoleId());
    const invite = (h, email) => app.request("/api/settings/invites", { method: "POST", headers: h, body: JSON.stringify({ email }) });
    const roles = (h, id, roleIds) => app.request("/api/settings/users/" + id, { method: "PATCH", headers: h, body: JSON.stringify({ roleIds }) });

    assert.equal((await invite(admin.headers, "off@example.test")).status, 200);
    assert.equal((await app.request("/api/security", { method: "PATCH", headers: admin.headers, body: JSON.stringify({ ownerApproval: true }) })).status, 403);
    assert.equal((await app.request("/api/security", { method: "PATCH", headers, body: JSON.stringify({ ownerApproval: true }) })).status, 200);

    const queuedInvite = await invite(admin.headers, "new@example.test");
    assert.equal(queuedInvite.status, 202);
    assert.equal((await queuedInvite.json()).pending, true);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM invites WHERE email = 'new@example.test'").get()).n, 0);

    const staffId = await staffRoleId();
    const queuedRole = await roles(admin.headers, member.id, [staffId]);
    assert.equal(queuedRole.status, 202);
    const memberRoles = await db.query("SELECT role_id FROM user_roles WHERE user_id = ?").all(member.id);
    assert.deepEqual(memberRoles.map((r) => r.role_id), [await memberRoleId()]);

    const plainRole = await db.query("INSERT INTO roles (name,permissions) VALUES ('Tester','[]') RETURNING id").get();
    assert.equal((await roles(admin.headers, member.id, [await memberRoleId(), plainRole.id])).status, 200);

    const editRole = await app.request("/api/settings/roles/" + plainRole.id, { method: "PATCH", headers: admin.headers, body: JSON.stringify({ permissions: ["dashboard"] }) });
    assert.equal(editRole.status, 403);

    const info = await (await app.request("/api/security", { headers })).json();
    assert.equal(info.approvals.length, 2);
    assert.equal((await app.request("/api/security", { headers: admin.headers }).then((r) => r.json())).approvals.length, 0);
    const [inviteReq, roleReq] = info.approvals;
    const decide = (h, id, d) => app.request("/api/security/approvals/" + id + "/" + d, { method: "POST", headers: h });
    assert.equal((await decide(admin.headers, inviteReq.id, "approve")).status, 403);
    assert.equal((await decide(headers, inviteReq.id, "approve")).status, 200);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM invites WHERE email = 'new@example.test'").get()).n, 1);
    assert.equal((await decide(headers, inviteReq.id, "approve")).status, 404);
    assert.equal((await decide(headers, roleReq.id, "reject")).status, 200);
    assert.ok(!(await db.query("SELECT role_id FROM user_roles WHERE user_id = ?").all(member.id)).some((r) => r.role_id === staffId));

    const again = await roles(admin.headers, member.id, [staffId]);
    assert.equal(again.status, 202);
    const second = (await (await app.request("/api/security", { headers })).json()).approvals[0];
    assert.equal((await decide(headers, second.id, "approve")).status, 200);
    assert.ok((await db.query("SELECT role_id FROM user_roles WHERE user_id = ?").all(member.id)).some((r) => r.role_id === staffId));

    assert.equal((await invite(headers, "owner-direct@example.test")).status, 200);
  `,
    ),
);
