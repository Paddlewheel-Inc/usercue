import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "an API key records its last use at most once a minute",
  () =>
    withDatabase(
      staffSession +
        `
    const create = await app.request("/api/settings/api-keys", { method: "POST", headers,
      body: JSON.stringify({ name: "Automation", permissions: ["dashboard"] }) });
    assert.equal(create.status, 201, await create.clone().text());
    const key = await create.json();
    const auth = { Authorization: "Bearer " + key.key };
    const lastUsed = async () => (await db.query("SELECT last_used_at FROM api_keys WHERE id = ?").get(key.id)).last_used_at;
    const setLastUsed = (at) => db.query("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(at, key.id);
    const use = async () => assert.equal((await app.request("/api/v1/me", { headers: auth })).status, 200);

    assert.equal(await lastUsed(), null);
    await use();
    const now = Math.floor(Date.now() / 1000);
    assert.ok(Math.abs((await lastUsed()) - now) <= 5);

    await setLastUsed(now - 30);
    await use();
    assert.equal(await lastUsed(), now - 30);

    await setLastUsed(now - 120);
    await use();
    assert.ok((await lastUsed()) >= now - 5);
  `,
    ),
);
