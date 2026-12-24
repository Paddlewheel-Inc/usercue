import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "scoped and expiring credentials cannot administer API keys",
  () =>
    withDatabase(
      staffSession +
        `
    const me = await (await app.request("/api/auth/me", { headers })).json();
    for (const [permissions, expiry] of [[["dashboard"], "never"], [me.user.permissions, "7d"]]) {
      const create = await app.request("/api/settings/api-keys", { method: "POST", headers,
        body: JSON.stringify({name: "Automation", permissions, expiry}) });
      assert.equal(create.status, 201, await create.clone().text());
      const key = await create.json();
      const auth = { Authorization: "Bearer " + key.key, "Content-Type": "application/json" };
      assert.equal((await app.request("/api/v1/me", {headers: auth})).status, 200);
      assert.equal((await app.request("/api/v1/settings/api-keys", {method:"POST", headers: auth, body: JSON.stringify({name:"New"})})).status, 403);
      assert.equal((await app.request("/api/v1/settings/api-keys/" + key.id, {method:"PATCH", headers: auth, body: JSON.stringify({expiry:"never"})})).status, 403);
    }
  `,
    ),
);

const setup = `
  const { sessionKey } = await import("./apps/server/src/secret");
  const { staffRoleId, setUserRoles } = await import("./apps/server/src/roles");
  const post = (path, extra = headers, body = {}) =>
    app.request(path, { method: "POST", headers: extra, body: JSON.stringify(body) });
  const bearer = (key) => ({ Authorization: "Bearer " + key, "Content-Type": "application/json" });
  const works = async (key) => (await app.request("/api/v1/me", { headers: bearer(key) })).status;
  const sessionFor = async (userId, confirmedAt) => {
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at, confirmed_at) VALUES (?, ?, ?, ?)")
      .run(sessionKey(token), userId, Math.floor(Date.now() / 1000) + 3600, confirmedAt);
    return { ...headers, Cookie: "sid=" + token };
  };
  const owner = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "regenerating an API key replaces its secret and keeps its settings",
  () =>
    withDatabase(
      staffSession +
        setup +
        `
    const created = await (await post("/api/settings/api-keys", headers, {
      name: "Website", permissions: ["dashboard"], expiry: "30d", allowedIps: [],
    })).json();
    assert.equal(await works(created.key), 200);

    const stale = await sessionFor(owner.id, 0);
    const blocked = await post("/api/settings/api-keys/" + created.id + "/regenerate", stale);
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).code, "confirm_required");
    assert.equal(await works(created.key), 200);

    const res = await post("/api/settings/api-keys/" + created.id + "/regenerate");
    assert.equal(res.status, 200, await res.clone().text());
    const next = await res.json();
    assert.match(next.key, /^uc_/);
    assert.notEqual(next.key, created.key);
    assert.equal(next.lastUsedAt, null);
    for (const field of ["id", "name", "permissions", "expiresAt", "allowedIps", "createdAt"]) {
      assert.deepEqual(next[field], created[field], field);
    }
    assert.equal(await works(created.key), 401);
    assert.equal(await works(next.key), 200);
    const list = await (await app.request("/api/settings/api-keys", { headers })).text();
    assert.ok(!list.includes(next.key));
    const audit = await db.query("SELECT * FROM audit_log WHERE action = 'api_key.regenerated'").all();
    assert.equal(audit.length, 1);
    assert.ok(!JSON.stringify(audit).includes(next.key));
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "only the owner of a working key can regenerate it",
  () =>
    withDatabase(
      staffSession +
        setup +
        `
    const person = await db.query("INSERT INTO users (name, email, password_hash) VALUES ('Marcus', 'marcus@example.test', 'x') RETURNING id").get();
    await setUserRoles(person.id, [await staffRoleId()]);
    const now = Math.floor(Date.now() / 1000);
    const marcus = await sessionFor(person.id, now);
    const mine = await (await post("/api/settings/api-keys", headers, { name: "Owner key" })).json();
    const theirs = await (await post("/api/settings/api-keys", marcus, { name: "Staff key" })).json();
    assert.equal((await post("/api/settings/api-keys/" + mine.id + "/regenerate", marcus)).status, 404);
    assert.equal((await post("/api/settings/api-keys/" + theirs.id + "/regenerate")).status, 404);
    assert.equal((await post("/api/v1/settings/api-keys/" + mine.id + "/regenerate", bearer(mine.key))).status, 403);
    await setUserRoles(person.id, []);
    assert.equal((await post("/api/settings/api-keys/" + theirs.id + "/regenerate", marcus)).status, 403);
    const guest = await post("/api/settings/api-keys/" + mine.id + "/regenerate", { "Content-Type": "application/json" });
    assert.ok([401, 403].includes(guest.status));
    assert.equal(await works(mine.key), 200);

    await db.query("UPDATE api_keys SET expires_at = ? WHERE id = ?").run(now - 60, mine.id);
    const expired = await post("/api/settings/api-keys/" + mine.id + "/regenerate");
    assert.equal(expired.status, 404);
    assert.match((await expired.json()).error, /expired/);
  `,
    ),
);
