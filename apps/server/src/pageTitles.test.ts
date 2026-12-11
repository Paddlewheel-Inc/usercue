import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("served pages get the same titles the app shows", () =>
  withDatabase(`
    import { getWorkspace } from "./apps/server/src/workspace";
    import { metaTags, ogEntry, ogPost, entryMeta, postMeta, routeTitle, siteMeta } from "./apps/server/src/og";

    await getWorkspace();
    const branding = { name: "Acme <Feedback>", description: "", faviconUrl: "/f.svg", shareImageUrl: "/og.png" };
    const origin = "https://example.test";

    const { id: board } = await db.query(
      "INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id",
    ).get();
    const { id: hiddenBoard } = await db.query(
      "INSERT INTO boards (slug, name, visibility) VALUES ('secret', 'Secret', 'members') RETURNING id",
    ).get();
    const { id: post } = await db.query(
      "INSERT INTO posts (board_id, title, body, author_name, og_title) VALUES (?, 'Dark mode', '', 'A', 'Night theme') RETURNING id",
    ).get(board);
    const { id: hidden } = await db.query(
      "INSERT INTO posts (board_id, title, body, author_name) VALUES (?, 'Secret plan', '', 'A') RETURNING id",
    ).get(hiddenBoard);

    const meta = postMeta(origin, await ogPost.get(post), branding);
    assert.equal(meta.pageTitle, "Dark mode · Acme <Feedback>");
    assert.equal(meta.title, "Night theme · Acme <Feedback>");
    const tags = metaTags(meta);
    assert.ok(tags.includes("<title>Dark mode · Acme &lt;Feedback&gt;</title>"));
    assert.ok(tags.includes('property="og:title" content="Night theme · Acme &lt;Feedback&gt;"'));

    assert.equal(await ogPost.get(hidden), undefined);
    const fallback = metaTags(siteMeta(origin, "/post/" + hidden, branding, await routeTitle("/post/" + hidden)));
    assert.ok(fallback.includes("<title>Acme &lt;Feedback&gt;</title>"));
    assert.ok(!fallback.includes("Secret plan"));

    const { id: entry } = await db.query(
      "INSERT INTO changelog_entries (title, body, author_name, published_at) VALUES ('Faster boards', '', 'Staff', 1) RETURNING id",
    ).get();
    assert.equal(entryMeta(origin, await ogEntry.get(entry), branding).pageTitle, "Faster boards · Acme <Feedback>");

    assert.equal(await routeTitle("/"), null);
    assert.equal(await routeTitle("/roadmap"), "Roadmap");
    await db.query("UPDATE workspace SET roadmap_title = 'What is next' WHERE id = 1").run();
    assert.equal(await routeTitle("/roadmap"), "What is next");
    assert.equal(await routeTitle("/changelog"), null);
    await db.query("UPDATE workspace SET changelog_enabled = 1 WHERE id = 1").run();
    assert.equal(await routeTitle("/changelog"), "Changelog");
    assert.equal(await routeTitle("/staff"), null);
    assert.equal(await routeTitle("/login"), "Sign in");
    assert.equal(siteMeta(origin, "/login", { ...branding, name: "UserCue" }, "Sign in").pageTitle, "Sign in · UserCue");
  `),
);
