import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("subscribers confirm, get queued and leave", () =>
  withDatabase(`
    import { app } from "./apps/server/src/app";
    import { db } from "./apps/server/src/db";
    import { subscriberToken } from "./apps/server/src/changelogSubscribers";

    const post = (path, body) => app.request("/api/changelog-subscribers" + path, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal((await post("", { email: "reader@example.test" })).status, 400);
    assert.equal((await post("", { email: "nope" })).status, 400);

    const { id } = await db.query(
      "INSERT INTO changelog_subscribers (email, requested_at) VALUES ('reader@example.test', 0) RETURNING id",
    ).get();
    const token = subscriberToken(id);
    const read = async () => (await app.request("/api/changelog-subscribers/" + token)).json();
    assert.equal((await read()).confirmed, false);
    assert.equal((await post("/" + token + "x/confirm")).status, 404);
    assert.equal((await post("/" + token + "/confirm")).status, 200);
    assert.equal((await read()).confirmed, true);
    assert.equal((await post("/" + token + "/unsubscribe")).status, 200);
    assert.equal((await post("/" + token + "/confirm")).status, 404);
  `),
);
