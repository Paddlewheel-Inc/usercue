import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a password change ends other sessions after a legacy session upgrade",
  () =>
    withDatabase(
      staffSession +
        `
    const account = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    const legacy = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)").run(legacy, account.id, Math.floor(Date.now()/1000) + 3600);
    await initDb();
    const getMe = async token => (await (await app.request("/api/auth/me", {headers: {Cookie: token}})).json()).user;
    assert.equal((await getMe("sid=" + legacy)).id, account.id);
    const update = await app.request("/api/auth/me", {method: "PATCH", headers, body: JSON.stringify({currentPassword:password, password:crypto.randomUUID()})});
    assert.equal(update.status, 200);
    assert.equal(await getMe("sid=" + legacy), null);
    assert.equal((await getMe(cookie)).id, account.id);
    const sessions = await db.query("SELECT id FROM sessions").all();
    assert.equal(sessions.length, 1);
    assert.match(sessions[0].id, /^sha256:[0-9a-f]{64}$/);
  `,
    ),
);
