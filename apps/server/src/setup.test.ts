import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("workspace setup creates one owner and one board", () =>
  withDatabase(`
    import { app } from "./apps/server/src/app";
    import { initRoles } from "./apps/server/src/roles";
    await initRoles();
    const setup = email => app.request("/api/auth/setup", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Owner", email, password: crypto.randomUUID() }) });
    const replies = await Promise.all(["one@example.test", "two@example.test"].map(setup));
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 403]);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM user_roles").get()).n, 1);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM boards").get()).n, 1);
  `),
);
