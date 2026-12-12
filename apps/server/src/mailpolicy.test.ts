import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "turning off an email type stops only that email",
  () =>
    withDatabase(`
    ${staffSession}
    import { env } from "./apps/server/src/env";
    import { deliverAnnouncements } from "./apps/server/src/deliveries";
    import { queueShipped } from "./apps/server/src/shipping";
    import { sendInviteEmail } from "./apps/server/src/mail";
    import { notifyMentions } from "./apps/server/src/mentions";
    const sent = [];
    globalThis.fetch = async (url, options) => {
      sent.push(JSON.parse(options.body).subject);
      return Response.json({ id: "ok" });
    };
    env.postboundApiKey = "fixture"; env.postboundFrom = "staff@example.test";
    await db.exec("UPDATE workspace SET postbound_enabled = 1");
    const policy = await (await app.request("/api/settings/email-policy", { headers })).json();
    assert.ok(policy.kinds.every((kind) => kind.enabled));
    assert.deepEqual(policy.kinds.map((kind) => kind.id), ["status", "shipped", "comment", "mention", "testing", "digest", "invite", "approval"]);
    const saved = await app.request("/api/settings/email-policy", {
      method: "PATCH", headers, body: JSON.stringify({ kinds: { shipped: false, invite: false } }),
    });
    assert.equal(saved.status, 200);
    assert.deepEqual((await saved.json()).kinds.filter((kind) => !kind.enabled).map((kind) => kind.id), ["shipped", "invite"]);
    const anonymous = await app.request("/api/settings/email-policy", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal(anonymous.status, 401);

    const board = await db.query("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas') RETURNING id").get();
    const post = await db.query("INSERT INTO posts (board_id,title,author_name,status) VALUES (?,'Done','Staff','complete') RETURNING id").get(board.id);
    const reader = await db.query("INSERT INTO users (name,email) VALUES ('Reader','reader@example.test') RETURNING id").get();
    await db.query("INSERT INTO votes (post_id,voter_id,user_id) VALUES (?, 'r', ?)").run(post.id, reader.id);
    await db.transaction(() => queueShipped(post.id, "https://example.test"));
    await deliverAnnouncements();
    assert.equal((await db.query("SELECT count(*)::int AS n FROM notifications WHERE kind = 'shipped'").get()).n, 1);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM announcement_deliveries").get()).n, 0);
    assert.deepEqual(sent, []);
    assert.deepEqual(await sendInviteEmail("new@example.test", "https://example.test/join/x"), { sent: false, error: "Invite email is turned off" });

    await notifyMentions({
      html: '<p><span data-mention="' + reader.id + '">@Reader</span></p>', origin: "https://example.test",
      path: "/post/" + post.id, commentId: 1, title: "Done", authorName: "Staff", authorId: null, authorStaff: true,
    });
    assert.deepEqual(sent, ["Staff mentioned you on “Done”"]);
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "emails over the limit are held and sent as one summary per person",
  () =>
    withDatabase(`
    ${staffSession}
    import { env } from "./apps/server/src/env";
    import { deliverAnnouncements } from "./apps/server/src/deliveries";
    import { queueShipped } from "./apps/server/src/shipping";
    import { flushHeldEmails } from "./apps/server/src/mailpolicy";
    const sent = [];
    globalThis.fetch = async (url, options) => {
      sent.push(JSON.parse(options.body));
      return Response.json({ id: "ok" });
    };
    env.postboundApiKey = "fixture"; env.postboundFrom = "staff@example.test";
    await db.exec("UPDATE workspace SET postbound_enabled = 1");
    const saved = await app.request("/api/settings/email-policy", {
      method: "PATCH", headers, body: JSON.stringify({ limits: { hourly: 1 } }),
    });
    assert.deepEqual((await saved.json()).limits, { hourly: 1, daily: 0 });
    const bad = await app.request("/api/settings/email-policy", { method: "PATCH", headers, body: JSON.stringify({ limits: { hourly: -1 } }) });
    assert.equal(bad.status, 400);

    const board = await db.query("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas') RETURNING id").get();
    const posts = [];
    for (const title of ["One", "Two"]) {
      posts.push((await db.query("INSERT INTO posts (board_id,title,author_name,status) VALUES (?,?,'Staff','complete') RETURNING id").get(board.id, title)).id);
    }
    for (const name of ["ada", "bob"]) {
      const user = await db.query("INSERT INTO users (name,email) VALUES (?, ?) RETURNING id").get(name, name + "@example.test");
      for (const post of posts) await db.query("INSERT INTO votes (post_id,voter_id,user_id) VALUES (?, ?, ?)").run(post, name, user.id);
    }
    for (const post of posts) await db.transaction(() => queueShipped(post, "https://example.test"));
    await deliverAnnouncements();
    assert.equal(sent.length, 1);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM held_emails").get()).n, 3);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM announcement_deliveries").get()).n, 0);

    await flushHeldEmails();
    assert.equal(sent.length, 1);
    await db.exec("UPDATE held_emails SET created_at = NOW() - INTERVAL '2 hours'");
    await flushHeldEmails();
    assert.equal(sent.length, 1);
    await db.exec("UPDATE email_sends SET sent_at = NOW() - INTERVAL '2 hours'");
    await flushHeldEmails();
    assert.equal(sent.length, 2);
    await db.exec("UPDATE email_sends SET sent_at = NOW() - INTERVAL '2 hours'");
    await flushHeldEmails();
    assert.equal(sent.length, 3);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM held_emails").get()).n, 0);
    const summaries = sent.slice(1);
    assert.deepEqual(summaries.map((mail) => mail.to).sort(), ["ada@example.test", "bob@example.test"]);
    const counts = summaries.map((mail) => mail.subject).sort();
    assert.deepEqual(counts, ["1 update from UserCue", "2 updates from UserCue"]);
    const big = summaries.find((mail) => mail.subject.startsWith("2"));
    assert.ok(big.html.includes("/post/" + posts[0]) && big.html.includes("/post/" + posts[1]));
    assert.ok(big.html.includes("/unsubscribe/"));

    await app.request("/api/settings/email-policy", { method: "PATCH", headers, body: JSON.stringify({ limits: { hourly: 0, daily: 3 } }) });
    await db.exec("UPDATE email_sends SET sent_at = NOW() - INTERVAL '3 hours'");
    const third = (await db.query("INSERT INTO posts (board_id,title,author_name,status) VALUES (?,'Three','Staff','complete') RETURNING id").get(board.id)).id;
    await db.query("INSERT INTO votes (post_id,voter_id,user_id) SELECT ?, name, id FROM users WHERE name = 'ada'").run(third);
    await db.transaction(() => queueShipped(third, "https://example.test"));
    await deliverAnnouncements();
    assert.equal(sent.length, 3);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM held_emails").get()).n, 1);
    await app.request("/api/settings/email-policy", { method: "PATCH", headers, body: JSON.stringify({ limits: { daily: 0 } }) });
    await flushHeldEmails();
    assert.equal(sent.length, 4);
    assert.equal(sent[3].subject, "1 update from UserCue");
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a held summary that keeps failing is retried hourly and dropped after five tries",
  () =>
    withDatabase(`
    ${staffSession}
    import { env } from "./apps/server/src/env";
    import { flushHeldEmails } from "./apps/server/src/mailpolicy";
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return new Response("down", { status: 500 });
    };
    console.error = () => {};
    env.postboundApiKey = "fixture"; env.postboundFrom = "staff@example.test";
    await db.exec("UPDATE workspace SET postbound_enabled = 1");
    await app.request("/api/settings/email-policy", { method: "PATCH", headers, body: JSON.stringify({ limits: { hourly: 5 } }) });
    const user = await db.query("INSERT INTO users (name,email) VALUES ('Ada','ada@example.test') RETURNING id").get();
    await db.query(
      "INSERT INTO held_emails (user_id, kind, title, url, created_at) VALUES (?, 'shipped', 'Dark mode', 'https://example.test/post/1', NOW() - INTERVAL '3 hours')",
    ).run(user.id);
    const held = () => db.query("SELECT created_at, attempts FROM held_emails").all();
    const original = (await held())[0].created_at.getTime();

    await flushHeldEmails();
    assert.equal(calls, 1);
    let rows = await held();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].created_at.getTime(), original);
    assert.equal(rows[0].attempts, 1);

    await flushHeldEmails();
    assert.equal(calls, 1);

    for (let attempt = 2; attempt <= 5; attempt++) {
      await db.exec("UPDATE held_emails SET available_at = NOW() - INTERVAL '1 second'");
      await flushHeldEmails();
      assert.equal(calls, attempt);
    }
    assert.deepEqual(await held(), []);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM email_sends").get()).n, 0);
  `),
  30000,
);
