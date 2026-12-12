import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "signed-in people pick types, get queued and leave",
  () =>
    withDatabase(`
    ${staffSession}
    import { db } from "./apps/server/src/db";
    import { queueChangelogEmails, subscriberToken } from "./apps/server/src/changelogSubscribers";

    const send = (path, body, head = headers) => app.request("/api/changelog-subscribers" + path, {
      method: "POST", headers: head, body: body ? JSON.stringify(body) : undefined,
    });
    const guest = { "Content-Type": "application/json" };
    assert.equal((await send("/me", { kinds: ["New"] }, guest)).status, 401);
    await db.query(
      "UPDATE workspace SET smtp_host = '127.0.0.1', smtp_from = 'a@example.test', smtp_enabled = 1, changelog_enabled = 1",
    ).run();
    assert.equal((await send("/me", { kinds: [] })).status, 400);
    assert.equal((await send("/me", { kinds: ["Fixed"] })).status, 200);
    const read = async () => (await app.request("/api/changelog-subscribers/me", { headers })).json();
    assert.deepEqual((await read()).kinds, ["Fixed"]);

    const entry = async (label) => {
      const { id } = await db.query(
        "INSERT INTO changelog_entries (title, author_name, published_at) VALUES ('Out', 'A', 100) RETURNING id",
      ).get();
      await db.query("INSERT INTO changelog_sections (entry_id, label) VALUES (?, ?)").run(id, label);
      await queueChangelogEmails(id, "https://example.test");
      return id;
    };
    await entry("New");
    const wanted = await entry("Fixed");
    const queued = await db.query("SELECT entry_id FROM changelog_deliveries").all();
    assert.deepEqual(queued.map((row) => row.entry_id), [wanted]);

    const { id } = await db.query("SELECT id FROM changelog_subscribers").get();
    const token = subscriberToken(id);
    assert.equal((await send("/" + token + "x/unsubscribe", null, guest)).status, 404);
    assert.equal((await send("/" + token + "/unsubscribe", null, guest)).status, 200);
    assert.equal((await read()).kinds, null);
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)("the widget feed follows the changelog setting", () =>
  withDatabase(`
    import { app } from "./apps/server/src/app";
    import { db } from "./apps/server/src/db";
    import { saveWorkspace } from "./apps/server/src/workspace";
    const feed = async () => {
      const response = await app.request("/api/embed/updates");
      assert.equal(response.headers.get("access-control-allow-origin"), "*");
      return (await response.json()).published;
    };
    await feed();
    await db.query(
      "INSERT INTO changelog_entries (title, author_name, published_at) VALUES ('Out', 'A', 100), ('Later', 'A', 99999999999)",
    ).run();
    await saveWorkspace({ changelogEnabled: false });
    assert.deepEqual(await feed(), []);
    await saveWorkspace({ changelogEnabled: true });
    assert.deepEqual((await feed()).map(Number), [100]);
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "deleting a person stops changelog emails to their address",
  () =>
    withDatabase(`
    ${staffSession}
    import { db } from "./apps/server/src/db";
    import { subscribe } from "./apps/server/src/changelogSubscribers";

    const person = db.query("INSERT INTO users (email, name) VALUES (?, ?) RETURNING id");
    const gone = await person.get("Gone@Example.test", "Gone");
    const twin = await person.get("twin@example.test", "Twin");
    await person.get("TWIN@example.test", "Twin again");
    await person.get("kept@example.test", "Kept");
    await subscribe("Gone@Example.test", ["New"]);
    await subscribe("twin@example.test", ["New"]);
    await subscribe("kept@example.test", ["New"]);
    const { id: entry } = await db.query(
      "INSERT INTO changelog_entries (title, author_name, published_at) VALUES ('Out', 'A', 100) RETURNING id",
    ).get();
    await db.query(
      "INSERT INTO changelog_deliveries (subscriber_id, entry_id, origin) SELECT id, ?, 'https://example.test' FROM changelog_subscribers",
    ).run(entry);

    const remove = (id) => app.request("/api/settings/users/" + id, { method: "DELETE", headers });
    assert.equal((await remove(gone.id)).status, 200);
    assert.equal((await remove(twin.id)).status, 200);

    const left = await db.query(
      "SELECT s.email FROM changelog_subscribers s JOIN changelog_deliveries d ON d.subscriber_id = s.id ORDER BY s.email",
    ).all();
    assert.deepEqual(left.map((row) => row.email), ["kept@example.test", "twin@example.test"]);
  `),
);
