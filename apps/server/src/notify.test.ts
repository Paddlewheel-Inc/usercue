import { expect, test } from "bun:test";
import { withDatabase } from "../test/database";
import { changelogText } from "./notify";

const bold = (label: string) => `**${label}**`;

test("chat posts keep code blocks as fenced code", () => {
  const html =
    "<div>Run this:</div><pre>if (a &lt; b) {\n  go();\n}</pre><div>Then <code>bun &amp; go</code></div>";
  expect(changelogText(html, bold, true)).toBe(
    "Run this:\n```\nif (a < b) {\n  go();\n}\n```\nThen `bun & go`",
  );
  expect(changelogText(html, bold)).toBe("Run this:\nif (a < b) {\n  go();\n}\nThen bun & go");
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a Discord message is posted again only when Discord says the old one is gone",
  () =>
    withDatabase(`
    import { encryptSecret } from "./apps/server/src/secret";
    import { notifyChangelog, notifyNewPost, notifyStatusChange } from "./apps/server/src/notify";
    const hook = "https://discord.com/api/webhooks/1/abc";
    await db.query("UPDATE workspace SET discord_enabled = 1, discord_changelog = 1, discord_webhook_cipher = ?").run(encryptSecret(hook));
    let edit = () => new Response(null, { status: 200 });
    const calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push(options.method + " " + String(url).slice(hook.length));
      if (options.method === "PATCH") return edit();
      return Response.json({ id: "m" + calls.length });
    };
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const post = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Dark mode', 'Sam') RETURNING id").get(board.id);
    const info = { id: post.id, title: "Dark mode", body: "", authorName: "Sam", boardName: "Ideas", status: "open", voteCount: 0 };
    const saved = async () => (await db.query("SELECT message_id FROM post_discord WHERE post_id = ?").get(post.id))?.message_id;

    await notifyNewPost("https://feedback.example.test", info);
    assert.deepEqual(calls, ["POST ?wait=true"]);
    assert.equal(await saved(), "m1");

    for (const failure of [
      () => new Response("busy", { status: 500 }),
      () => new Response("slow down", { status: 429 }),
      () => { throw new DOMException("The operation timed out.", "TimeoutError"); },
    ]) {
      calls.length = 0;
      edit = failure;
      await notifyStatusChange("https://feedback.example.test", info, "Staff");
      assert.deepEqual(calls, ["PATCH /messages/m1"]);
      assert.equal(await saved(), "m1");
    }

    calls.length = 0;
    edit = () => Response.json({ message: "Unknown Message", code: 10008 }, { status: 404 });
    await notifyStatusChange("https://feedback.example.test", info, "Staff");
    assert.deepEqual(calls, ["PATCH /messages/m1", "POST ?wait=true"]);
    assert.equal(await saved(), "m2");

    const entry = await db.query("INSERT INTO changelog_entries (title, author_name) VALUES ('December', 'Jo') RETURNING id").get();
    const update = { id: entry.id, title: "December", body: "<p>New</p>", published_at: 1765000000, author_name: "Jo", author_avatar: null, contributors: "" };
    const savedEntry = async () => (await db.query("SELECT message_id FROM changelog_discord WHERE entry_id = ?").get(entry.id))?.message_id;
    calls.length = 0;
    await notifyChangelog("https://feedback.example.test", update);
    assert.equal(await savedEntry(), "m1");

    calls.length = 0;
    edit = () => new Response("busy", { status: 503 });
    await notifyChangelog("https://feedback.example.test", update);
    assert.deepEqual(calls, ["PATCH /messages/m1"]);
    assert.equal(await savedEntry(), "m1");

    calls.length = 0;
    edit = () => Response.json({ message: "Unknown Message", code: 10008 }, { status: 404 });
    await notifyChangelog("https://feedback.example.test", update);
    assert.deepEqual(calls, ["PATCH /messages/m1", "POST ?wait=true"]);
    assert.equal(await savedEntry(), "m2");
  `),
  30000,
);
