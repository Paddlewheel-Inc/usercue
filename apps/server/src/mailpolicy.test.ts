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
    assert.deepEqual(policy.kinds.map((kind) => kind.id), ["status", "shipped", "comment", "mention", "digest", "invite"]);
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
