import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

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

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a status change and a changelog announcement for the same suggestion do not deadlock",
  () =>
    withDatabase(
      staffSession +
        `
    import { announceChangelog } from "./apps/server/src/announce";
    await db.exec("UPDATE workspace SET changelog_enabled = 1; INSERT INTO workflow_statuses (id,name,icon,color,category,position) VALUES ('shipped','Shipped','default','#10b981','complete',5)");
    const board = await db.query("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas') RETURNING id").get();
    const post = await db.query("INSERT INTO posts (board_id,title,author_name,status) VALUES (?,'Done','Staff','complete') RETURNING id").get(board.id);
    const entry = await db.query("INSERT INTO changelog_entries (title,author_name) VALUES ('Release','Staff') RETURNING id").get();
    await db.query("INSERT INTO changelog_posts (entry_id,post_id) VALUES (?,?)").run(entry.id, post.id);
    const waiting = db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = current_setting('application_name') AND cardinality(pg_blocking_pids(pid)) > 0");
    const blocked = async (count) => {
      let n = 0;
      for (let i = 0; i < 200 && n < count; i++) {
        n = (await waiting.get()).n;
        if (n < count) await Bun.sleep(5);
      }
      assert.ok(n >= count, count + " transactions are waiting");
    };
    const locked = Promise.withResolvers();
    const release = Promise.withResolvers();
    // Holding the editor's row pauses the status change after it has locked the post.
    const holder = db.transaction(async () => {
      await db.query("SELECT id FROM users WHERE email = 'staff@example.test' FOR UPDATE").get();
      locked.resolve();
      await release.promise;
    });
    await locked.promise;
    let work;
    try {
      const edit = app.request("/api/posts/" + post.id, { method: "PATCH", headers, body: JSON.stringify({ status: "shipped" }) });
      await blocked(1);
      const announced = announceChangelog("https://example.test");
      await blocked(2);
      work = Promise.all([edit, announced]);
    } finally {
      release.resolve();
      await holder;
    }
    const [response] = await work;
    assert.equal(response.status, 200);
    const saved = await db.query("SELECT (SELECT announced_at IS NOT NULL FROM changelog_entries) AS announced, (SELECT count(*)::int FROM post_notices) AS notices").get();
    assert.deepEqual(saved, { announced: true, notices: 1 });
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "turning a changelog webhook off cancels its queued deliveries",
  () =>
    withDatabase(`
    import { announceChangelog } from "./apps/server/src/announce";
    import { deliverAnnouncements } from "./apps/server/src/deliveries";
    import { createWebhook, updateWebhook } from "./apps/server/src/webhooks";
    await db.exec("INSERT INTO workspace (id) VALUES (1) ON CONFLICT DO NOTHING; UPDATE workspace SET changelog_enabled = 1");
    const url = new URL("https://hooks.example.test/hook");
    let calls = 0;
    globalThis.fetch = async () => { calls++; return new Response(null, { status: 429 }); };
    const queued = async () => (await db.query("SELECT count(*)::int AS n FROM announcement_deliveries").get()).n;
    const cases = [
      [{ events: ["post.created"] }, { events: ["changelog.published"] }],
      [{ enabled: false }, { enabled: true }],
    ];
    for (const [off, on] of cases) {
      const { row } = await createWebhook({ name: "hook", url: url.href, events: ["changelog.published"] }, url);
      await db.exec("INSERT INTO changelog_entries (title,author_name) VALUES ('Release','Staff')");
      await announceChangelog();
      await deliverAnnouncements();
      const sent = calls;
      await updateWebhook(row.id, { name: "renamed" });
      assert.equal(await queued(), 1);
      await updateWebhook(row.id, off);
      assert.equal(await queued(), 0);
      await updateWebhook(row.id, on);
      await deliverAnnouncements();
      assert.equal(calls, sent);
      await db.exec("DELETE FROM webhooks");
    }
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a delivery that keeps failing is dropped after its last attempt",
  () =>
    withDatabase(`
    import { announceChangelog } from "./apps/server/src/announce";
    import { deliverAnnouncements, MAX_DELIVERY_ATTEMPTS } from "./apps/server/src/deliveries";
    import { createWebhook } from "./apps/server/src/webhooks";
    await db.exec("INSERT INTO workspace (id) VALUES (1) ON CONFLICT DO NOTHING; UPDATE workspace SET changelog_enabled = 1");
    const url = new URL("https://down.example.test/hook");
    await createWebhook({ name: "down", url: url.href, events: ["changelog.published"] }, url);
    await db.exec("INSERT INTO changelog_entries (title,author_name) VALUES ('Release','Staff')");
    await announceChangelog();
    let calls = 0;
    globalThis.fetch = async () => { calls++; return new Response(null, { status: 503 }); };
    const queued = async () => (await db.query("SELECT count(*)::int AS n FROM announcement_deliveries").get()).n;
    await db.query("UPDATE announcement_deliveries SET attempts = ?").run(MAX_DELIVERY_ATTEMPTS - 2);
    await deliverAnnouncements();
    assert.equal(await queued(), 1);
    await db.exec("UPDATE announcement_deliveries SET available_at = now()");
    const before = calls;
    await deliverAnnouncements();
    assert.ok(calls > before);
    assert.equal(await queued(), 0);
  `),
);
