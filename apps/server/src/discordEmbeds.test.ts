import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff customise the Discord embeds for suggestions and changelog updates",
  () =>
    withDatabase(`
    ${staffSession}
    import { encryptSecret } from "./apps/server/src/secret";
    import { changelogText, notifyChangelog, notifyNewPost } from "./apps/server/src/notify";
    const sent = [];
    globalThis.fetch = async (url, options) => {
      sent.push({ url: String(url), body: JSON.parse(options.body) });
      return Response.json({ id: "m" + sent.length });
    };
    const hook = "https://discord.com/api/webhooks/1/abc";
    await db.query("UPDATE workspace SET site_name = 'Acme', discord_enabled = 1, discord_changelog = 1, discord_webhook_cipher = ?").run(encryptSecret(hook));
    const call = async (method, path, body) => {
      const res = await app.request("/api/settings" + path, { method, headers, body: body && JSON.stringify(body) });
      return { status: res.status, json: await res.json() };
    };
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const post = await db.query("INSERT INTO posts (board_id, title, author_name, body) VALUES (?, 'Dark mode', 'Sam', '<p>Please add it</p>') RETURNING id").get(board.id);
    const info = { id: post.id, title: "Dark mode", body: "<p>Please add it</p>", authorName: "Sam", boardName: "Ideas", status: "open", voteCount: 3 };
    const embed = () => sent.at(-1).body.embeds[0];

    const initial = await call("GET", "/discord-embeds");
    assert.equal(initial.status, 200);
    assert.equal(initial.json.suggestion.custom, false);
    assert.equal(initial.json.suggestion.template.author, "Posted by {author}");

    await notifyNewPost("https://feedback.example.test", info);
    assert.equal(embed().title, "Dark mode");
    assert.equal(embed().author.name, "Posted by Sam");
    assert.equal(embed().fields.length, 3);
    assert.equal(embed().footer, undefined);

    const template = {
      title: "💡 {title} ({votes})",
      description: "{body}\\n\\nVote on {site}!",
      author: "",
      footer: "{board} · {status}",
      color: "#ff8800",
      fields: false,
    };
    assert.equal((await call("PUT", "/discord-embeds/suggestion", { ...template, footer: "{contributors}" })).status, 400);
    assert.equal((await call("PUT", "/discord-embeds/suggestion", { ...template, color: "orange" })).status, 400);
    assert.equal((await call("PUT", "/discord-embeds/suggestion", { ...template, title: "  " })).status, 400);
    const saved = await call("PUT", "/discord-embeds/suggestion", template);
    assert.equal(saved.status, 200);
    assert.equal(saved.json.suggestion.custom, true);
    assert.equal(saved.json.changelog.custom, false);

    sent.length = 0;
    await notifyNewPost("https://feedback.example.test", info);
    const custom = embed();
    assert.equal(custom.title, "💡 Dark mode (3 votes)");
    assert.equal(custom.description, "Please add it\\n\\nVote on Acme!");
    assert.equal(custom.author, undefined);
    assert.equal(custom.fields, undefined);
    assert.equal(custom.footer.text, "Ideas · Open");
    assert.equal(custom.color, 0xff8800);

    await call("PUT", "/discord-embeds/changelog", {
      title: "{site} update: {title}", description: "{body}", author: "Written by {author}",
      footer: "Thanks to {contributors}", color: "", fields: false,
    });
    sent.length = 0;
    const entry = await db.query("INSERT INTO changelog_entries (title, author_name) VALUES ('December', 'Jo') RETURNING id").get();
    await notifyChangelog("https://feedback.example.test", {
      id: entry.id, title: "December", body: "<p>New things</p>", published_at: 1765000000,
      author_name: "Jo", author_avatar: null, contributors: "Alex",
    });
    const update = sent.find((item) => item.url.startsWith(hook)).body.embeds[0];
    assert.equal(update.title, "Acme update: December");
    assert.equal(update.author.name, "Written by Jo");
    assert.equal(update.footer.text, "Thanks to Alex");
    assert.equal(update.fields, undefined);

    await call("PUT", "/discord-embeds/changelog", {
      title: "{title}", description: "{body}{body}{body}", author: "{author}",
      footer: "{body}", color: "", fields: true,
    });
    sent.length = 0;
    await notifyChangelog("https://feedback.example.test", {
      id: entry.id, title: "December", body: "<p>" + "word ".repeat(400) + "</p>", published_at: 1765000000,
      author_name: "Jo", author_avatar: null, contributors: "Alex ".repeat(200),
    });
    const big = sent.find((item) => item.url.startsWith(hook)).body.embeds[0];
    const size = big.title.length + (big.description?.length ?? 0) + big.author.name.length +
      (big.footer?.text.length ?? 0) + big.fields.reduce((n, f) => n + f.name.length + f.value.length, 0);
    assert.ok(size <= 6000, "embed is " + size + " characters");
    assert.ok(big.description.endsWith("…"));

    const code = changelogText("<p>" + "a".repeat(1400) + "</p><pre>" + "line\\n".repeat(60) + "</pre>", (l) => l, true);
    assert.equal(code.length <= 1500, true);
    assert.equal(code.match(/\\x60{3}/g).length, 2);

    const reset = await call("DELETE", "/discord-embeds/suggestion");
    assert.equal(reset.json.suggestion.custom, false);
    sent.length = 0;
    await notifyNewPost("https://feedback.example.test", info);
    assert.equal(embed().author.name, "Posted by Sam");
    assert.equal(embed().fields.length, 3);
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "Discord embeds show the first uploaded image unless staff turn it off",
  () =>
    withDatabase(`
    ${staffSession}
    import { encryptSecret } from "./apps/server/src/secret";
    import { notifyChangelog, notifyNewPost } from "./apps/server/src/notify";
    const sent = [];
    globalThis.fetch = async (url, options) => {
      sent.push({ url: String(url), body: JSON.parse(options.body) });
      return Response.json({ id: "m" + sent.length });
    };
    const hook = "https://discord.com/api/webhooks/1/abc";
    await db.query("UPDATE workspace SET discord_enabled = 1, discord_changelog = 1, discord_webhook_cipher = ?").run(encryptSecret(hook));
    const call = async (method, path, body) => {
      const res = await app.request("/api/settings" + path, { method, headers, body: body && JSON.stringify(body) });
      return { status: res.status, json: await res.json() };
    };
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const origin = "https://feedback.example.test";
    const image = async (body, from = origin) => {
      const post = await db.query("INSERT INTO posts (board_id, title, author_name, body) VALUES (?, 'Dark mode', 'Sam', ?) RETURNING id").get(board.id, body);
      sent.length = 0;
      await notifyNewPost(from, { id: post.id, title: "Dark mode", body, authorName: "Sam", boardName: "Ideas", status: "open" });
      return sent.at(-1).body.embeds[0].image;
    };

    const defaults = await call("GET", "/discord-embeds");
    assert.equal(defaults.json.suggestion.template.image, true);
    assert.equal(defaults.json.changelog.template.image, true);

    const both = '<p>Look</p><p><img src="/api/uploads/first.png"></p><img src="/api/uploads/second.jpg">';
    assert.deepEqual(await image(both), { url: origin + "/api/uploads/first.png" });
    assert.deepEqual(await image('<img src="' + origin + '/api/uploads/anim.gif">'), { url: origin + "/api/uploads/anim.gif" });
    assert.deepEqual(await image('<img src="/api/uploads/logo.svg"><img src="/api/uploads/shot.jpg">'), { url: origin + "/api/uploads/shot.jpg" });
    assert.equal(await image('<img src="https://elsewhere.example/x.png">'), undefined);
    assert.equal(await image('<img src="/api/uploads/../secret.png">'), undefined);
    assert.equal(await image("<p>No pictures</p>"), undefined);
    assert.equal(await image(both, "http://localhost:3000"), undefined);

    const off = { ...defaults.json.suggestion.template, image: false };
    assert.equal((await call("PUT", "/discord-embeds/suggestion", off)).json.suggestion.template.image, false);
    assert.equal(await image(both), undefined);

    const entry = await db.query("INSERT INTO changelog_entries (title, author_name) VALUES ('December', 'Jo') RETURNING id").get();
    const notice = { id: entry.id, title: "December", body: '<p>New</p><img src="/api/uploads/new.png">', published_at: 1765000000, author_name: "Jo", author_avatar: null, contributors: "" };
    sent.length = 0;
    await notifyChangelog(origin, notice);
    assert.deepEqual(sent.find((item) => item.url.startsWith(hook)).body.embeds[0].image, { url: origin + "/api/uploads/new.png" });

    await call("PUT", "/discord-embeds/changelog", { ...defaults.json.changelog.template, image: false });
    sent.length = 0;
    await notifyChangelog(origin, notice);
    assert.equal(sent.find((item) => item.url.startsWith(hook)).body.embeds[0].image, undefined);
  `),
  30000,
);
