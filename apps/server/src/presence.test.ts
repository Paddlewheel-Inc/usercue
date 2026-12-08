import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "people who opt in show as online for five minutes after their last visit",
  () =>
    withDatabase(`
    ${staffSession}
    import { sessionKey } from "./apps/server/src/secret";
    const person = async (name) => {
      const user = await db.query("INSERT INTO users (name, email) VALUES (?, ?) RETURNING id").get(name, name.toLowerCase() + "@example.test");
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), user.id, 4102444800);
      return { id: user.id, headers: { Cookie: "sid=" + token, "Content-Type": "application/json" } };
    };
    const robin = await person("Robin");
    const sky = await person("Sky");
    const online = async (...ids) =>
      (await (await app.request("/api/presence?ids=" + ids.join(","))).json()).online;
    const profile = async (id) => (await (await app.request("/api/profiles/" + id)).json());

    assert.deepEqual(await online(robin.id, sky.id), []);
    const me = await (await app.request("/api/profiles/me", { headers: robin.headers })).json();
    assert.deepEqual([me.showOnline, me.onlineIndicators], [false, true]);

    const opted = await app.request("/api/profiles/me", {
      method: "PATCH", headers: robin.headers, body: JSON.stringify({ showOnline: true }),
    });
    assert.equal((await opted.json()).showOnline, true);
    assert.deepEqual(await online(robin.id, sky.id), [robin.id]);
    assert.equal((await profile(robin.id)).online, true);
    assert.equal((await profile(sky.id)).online, false);

    await db.query("UPDATE users SET last_seen_at = EXTRACT(EPOCH FROM NOW())::BIGINT - 600 WHERE id = ?").run(robin.id);
    assert.deepEqual(await online(robin.id), []);

    await db.query("UPDATE users SET show_online = 1 WHERE id = ?").run(sky.id);
    await app.request("/api/auth/me", { headers: sky.headers });
    for (let i = 0; i < 20 && (await online(sky.id)).length === 0; i++) await Bun.sleep(25);
    assert.deepEqual(await online(sky.id), [sky.id]);

    await db.query("UPDATE users SET profile_hidden = 1 WHERE id = ?").run(sky.id);
    assert.deepEqual(await online(sky.id), []);
    await db.query("UPDATE users SET profile_hidden = 0 WHERE id = ?").run(sky.id);

    await app.request("/api/community/settings", {
      method: "PATCH", headers, body: JSON.stringify({ onlineIndicators: false }),
    });
    assert.deepEqual(await online(sky.id), []);
    assert.equal((await (await app.request("/api/auth/me")).json()).onlineIndicators, false);

    assert.equal((await app.request("/api/presence?ids=1,abc")).status, 400);
    const many = Array.from({ length: 101 }, (_, i) => i + 1).join(",");
    assert.equal((await app.request("/api/presence?ids=" + many)).status, 400);

    const off = await app.request("/api/profiles/me", {
      method: "PATCH", headers: robin.headers, body: JSON.stringify({ showOnline: false }),
    });
    assert.equal((await off.json()).showOnline, false);
    const row = await db.query("SELECT last_seen_at FROM users WHERE id = ?").get(robin.id);
    assert.equal(row.last_seen_at, null);
  `),
  30000,
);
