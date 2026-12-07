import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "pending approvals alert every active owner in the app and by email",
  () =>
    withDatabase(
      staffSession +
        `
    import { env } from "./apps/server/src/env";
    import { ownerRoleId, memberRoleId, staffRoleId, setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    import { setEnabledKinds } from "./apps/server/src/mailpolicy";
    const sent = [];
    globalThis.fetch = async (url, options) => {
      sent.push(JSON.parse(options.body));
      return Response.json({ id: "ok" });
    };
    env.postboundApiKey = "fixture"; env.postboundFrom = "staff@example.test";
    await db.exec("UPDATE workspace SET postbound_enabled = 1");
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
    const second = await createAccount("Second", await ownerRoleId());
    const away = await createAccount("Away", await ownerRoleId());
    await db.query("UPDATE users SET suspended = 1 WHERE id = ?").run(away.id);
    const quiet = await createAccount("Quiet", await ownerRoleId());
    await db.query("UPDATE users SET email_updates = 0 WHERE id = ?").run(quiet.id);
    const member = await createAccount("Member", await memberRoleId());
    const primary = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;

    assert.equal((await app.request("/api/security", { method: "PATCH", headers, body: JSON.stringify({ ownerApproval: true }) })).status, 200);
    const count = async (h) => (await (await app.request("/api/security/approvals/count", { headers: h })).json()).pending;
    assert.equal(await count(headers), 0);

    const queued = await app.request("/api/settings/invites", { method: "POST", headers: admin.headers, body: JSON.stringify({ email: "new@example.test" }) });
    assert.equal(queued.status, 202);
    const alerted = async () => (await db.query("SELECT user_id, title, path, actor_name FROM notifications WHERE kind = 'approval' ORDER BY id").all());
    for (let i = 0; i < 50 && (await alerted()).length < 3; i++) await Bun.sleep(20);
    await Bun.sleep(100);
    const first = await alerted();
    assert.deepEqual(first.map((row) => row.user_id).sort((a, b) => a - b), [primary, second.id, quiet.id].sort((a, b) => a - b));
    assert.ok(first.every((row) => row.path === "/admin/settings/security" && row.actor_name === "Admin"));
    assert.equal(first[0].title, "Invite new@example.test to staff");
    const mails = sent.map((mail) => mail.to).sort();
    assert.deepEqual(mails, ["second@example.test", "staff@example.test"]);
    assert.ok(sent.every((mail) => mail.subject === "Approval needed: Invite new@example.test to staff"));
    assert.ok(sent.every((mail) => mail.html.includes("/admin/settings/security") && mail.html.includes("/unsubscribe/")));

    const bell = await (await app.request("/api/notifications", { headers: second.headers })).json();
    assert.ok(JSON.stringify(bell).includes('"kind":"approval"'));
    assert.equal(await count(headers), 1);
    assert.equal(await count(admin.headers), 0);
    assert.equal((await app.request("/api/security/approvals/count", { headers: member.headers })).status, 403);

    const again = await app.request("/api/settings/invites", { method: "POST", headers: admin.headers, body: JSON.stringify({ email: "new@example.test" }) });
    assert.equal(again.status, 202);
    await Bun.sleep(150);
    assert.equal((await alerted()).length, 3);

    await setEnabledKinds({ approval: false });
    sent.length = 0;
    const role = await app.request("/api/settings/users/" + member.id, { method: "PATCH", headers: admin.headers, body: JSON.stringify({ roleIds: [await staffRoleId()] }) });
    assert.equal(role.status, 202, await role.clone().text());
    for (let i = 0; i < 50 && (await alerted()).length < 6; i++) await Bun.sleep(20);
    await Bun.sleep(100);
    assert.equal((await alerted()).length, 6);
    assert.equal(sent.length, 0);
    assert.equal(await count(second.headers), 2);

    const selfQueued = await app.request("/api/settings/invites", { method: "POST", headers: admin.headers, body: JSON.stringify({ email: "other@example.test" }) });
    assert.equal(selfQueued.status, 202);
  `,
    ),
);
