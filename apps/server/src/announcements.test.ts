import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "shipped notifications commit once for the whole audience",
  () =>
    withDatabase(`
    import { queueShipped } from "./apps/server/src/shipping";
    import { env } from "./apps/server/src/env";
    env.postboundApiKey = "fixture"; env.postboundFrom = "staff@example.test";
    await db.exec("INSERT INTO workspace (id) VALUES (1) ON CONFLICT DO NOTHING; UPDATE workspace SET postbound_enabled = 1");
    const board = await db.query("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas') RETURNING id").get();
    const post = await db.query("INSERT INTO posts (board_id,title,author_name,status) VALUES (?,'Done','Staff','complete') RETURNING id").get(board.id);
    await db.exec("INSERT INTO users (name,email) SELECT 'Reader', n || '@example.test' FROM generate_series(1,5001) n");
    await db.query("INSERT INTO votes (post_id,voter_id,user_id) SELECT ?::int, 'reader-' || id, id FROM users").run(post.id);
    await assert.rejects(db.transaction(async () => { await queueShipped(post.id, 'https://example.test'); throw new Error('rollback'); }));
    await Promise.all([1,2].map(() => db.transaction(() => queueShipped(post.id, 'https://example.test'))));
    const count = await db.query("SELECT (SELECT count(*) FROM notifications)::int AS notices, (SELECT count(*) FROM announcement_deliveries)::int AS emails").get();
    assert.deepEqual(count, { notices: 5001, emails: 5001 });
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "changelog webhook retries keep the event ID and skip successful recipients",
  () =>
    withDatabase(`
    import { announceChangelog } from "./apps/server/src/announce";
    import { deliverAnnouncements } from "./apps/server/src/deliveries";
    import { createWebhook } from "./apps/server/src/webhooks";
    await db.exec("INSERT INTO workspace (id) VALUES (1) ON CONFLICT DO NOTHING; UPDATE workspace SET changelog_enabled = 1");
    for (const name of ["first", "second"]) {
      const url = new URL("https://" + name + ".example.test/hook");
      await createWebhook({ name, url: url.href, events: ["changelog.published"] }, url);
    }
    await db.exec("INSERT INTO changelog_entries (title,author_name) VALUES ('Release','Staff')");
    await Promise.all([announceChangelog(), announceChangelog()]);
    const calls = [];
    let accepting = false;
    globalThis.fetch = async (url, options) => {
      calls.push({ url, body: options.body });
      return new Response(null, { status: String(url).includes("second") && !accepting ? 429 : 204 });
    };
    await deliverAnnouncements();
    assert.equal((await db.query("SELECT count(*)::int AS n FROM announcement_deliveries").get()).n, 1);
    accepting = true;
    await db.exec("UPDATE announcement_deliveries SET available_at = now()");
    await deliverAnnouncements();
    assert.equal(calls.filter(c => c.url.includes("first")).length, 1);
    const retries = calls.filter(c => c.url.includes("second"));
    assert.equal(retries.length, 2);
    assert.equal(retries[0].body, retries[1].body);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM announcement_deliveries").get()).n, 0);
  `),
);
