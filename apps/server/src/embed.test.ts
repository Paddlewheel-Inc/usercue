import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("only the embed pages can be framed", () =>
  withDatabase(`
    import { app } from "./apps/server/src/app";
    const frameHeader = async (path) => (await app.request(path)).headers.get("x-frame-options");
    assert.equal(await frameHeader("/embed/feedback"), null);
    assert.equal(await frameHeader("/embed/roadmap/"), null);
    assert.equal(await frameHeader("/embed/changelog"), null);
    assert.equal(await frameHeader("/embed/admin"), "SAMEORIGIN");
    assert.equal(await frameHeader("/embed"), "SAMEORIGIN");
    assert.equal(await frameHeader("/admin"), "SAMEORIGIN");
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)("other sites can load the embed script", () =>
  withDatabase(`
    import { app } from "./apps/server/src/app";
    const policy = async (path) =>
      (await app.request(path)).headers.get("cross-origin-resource-policy");
    assert.equal(await policy("/api/embed.js"), "cross-origin");
    assert.equal(await policy("/api/auth/me"), "same-origin");
    assert.equal(await policy("/embed/feedback"), "same-origin");
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the widget feed is reused for a minute but follows maintenance and the changelog setting",
  () =>
    withDatabase(`
    import { app } from "./apps/server/src/app";
    import { saveMaintenance } from "./apps/server/src/maintenance";
    import { saveWorkspace } from "./apps/server/src/workspace";
    const feed = async () => (await (await app.request("/api/embed/updates")).json()).published;
    const publish = (title, at) =>
      db.query("INSERT INTO changelog_entries (title, author_name, published_at) VALUES (?, 'A', ?)").run(title, at);

    await saveWorkspace({ changelogEnabled: true });
    await publish("First", 100);
    assert.deepEqual(await feed(), [100]);

    await publish("Second", 200);
    const statement = Object.getPrototypeOf(db.query("SELECT 1"));
    const original = { get: statement.get, all: statement.all };
    let queries = 0;
    for (const name of ["get", "all"]) {
      statement[name] = function (...args) {
        queries++;
        return original[name].apply(this, args);
      };
    }
    assert.deepEqual(await feed(), [100]);
    Object.assign(statement, original);
    assert.equal(queries, 0);

    await saveMaintenance(true, "Back soon.", null);
    assert.deepEqual(await feed(), []);
    await saveMaintenance(false, "", null);
    assert.deepEqual(await feed(), [200, 100]);
    await saveWorkspace({ changelogEnabled: false });
    assert.deepEqual(await feed(), []);
    await saveWorkspace({ changelogEnabled: true });
    assert.deepEqual(await feed(), [200, 100]);

    await publish("Third", 300);
    const now = Date.now;
    Date.now = () => now() + 61_000;
    assert.deepEqual(await feed(), [300, 200, 100]);
    Date.now = now;
  `),
);
