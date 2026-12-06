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
