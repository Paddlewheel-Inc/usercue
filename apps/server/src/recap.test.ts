import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a recap counts one person's year and hides posts they can no longer see",
  () =>
    withDatabase(
      `
    import { setSystemTime } from "bun:test";
    setSystemTime(new Date("2026-11-15T12:00:00Z"));
    ${staffSession}
    import { sessionKey } from "./apps/server/src/secret";
    const at = (iso) => Math.floor(Date.parse(iso) / 1000);
    const member = await db.query("INSERT INTO users (name, email) VALUES ('Ada', 'ada@example.test') RETURNING id").get();
    const other = await db.query("INSERT INTO users (name, email) VALUES ('Bo', 'bo@example.test') RETURNING id").get();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey("ada-token"), member.id, at("2099-01-01"));
    const ada = { Cookie: "sid=ada-token" };
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const post = (title, author, created, status = "open", visibility = "public") =>
      db.query("INSERT INTO posts (board_id, title, author_name, author_id, created_at, status, visibility) VALUES (?, ?, 'x', ?, ?, ?, ?) RETURNING id")
        .get(board.id, title, author, at(created), status, visibility);
    const dark = await post("Dark mode", member.id, "2025-03-02T10:00:00Z", "complete");
    const secret = await post("Secret plan", member.id, "2025-07-09T10:00:00Z", "complete", "roles");
    await post("Old idea", member.id, "2024-05-01T10:00:00Z");
    const others = await post("Export", other.id, "2025-03-20T10:00:00Z");
    const vote = (postId, userId, created) =>
      db.query("INSERT INTO votes (post_id, voter_id, user_id, created_at) VALUES (?, ?, ?, ?)").run(postId, "u" + userId + "-" + postId, userId, at(created));
    await vote(dark.id, other.id, "2025-03-03T10:00:00Z");
    await vote(dark.id, member.id, "2025-03-02T10:00:00Z");
    await vote(others.id, member.id, "2025-03-21T10:00:00Z");
    await vote(dark.id, null, "2026-01-02T10:00:00Z");
    await db.query("INSERT INTO comments (post_id, author_name, author_id, body, created_at) VALUES (?, 'Ada', ?, 'Yes', ?)").run(others.id, member.id, at("2025-03-22T10:00:00Z"));
    const change = (postId, created) =>
      db.query("INSERT INTO status_changes (post_id, status, actor_name, created_at) VALUES (?, 'complete', 'Staff', ?)").run(postId, at(created));
    await change(dark.id, "2025-11-30T10:00:00Z");
    await change(secret.id, "2025-12-01T10:00:00Z");
    await db.exec("UPDATE posts SET vote_count = (SELECT COUNT(*) FROM votes WHERE post_id = posts.id)");

    const res = await app.request("/api/recap?year=2025", { headers: ada });
    assert.equal(res.status, 200);
    const recap = await res.json();
    assert.ok(recap.years.includes(2025) && recap.years.includes(2024));
    assert.equal(recap.year, 2025);
    assert.equal(recap.posts, 2);
    assert.equal(recap.votesCast, 2);
    assert.equal(recap.votesReceived, 1);
    assert.equal(recap.comments, 1);
    assert.equal(recap.shipped, 2);
    assert.deepEqual(recap.shippedPosts, [{ id: dark.id, title: "Dark mode" }]);
    assert.equal(recap.topPost.title, "Dark mode");
    assert.equal(recap.topBoard.name, "Ideas");
    assert.equal(recap.busiestMonth, 3);
    assert.deepEqual(recap.community, { posts: 2, shipped: 1, people: 2 });

    assert.equal((await app.request("/api/recap?year=1999", { headers: ada })).status, 404);
    const { recapYears } = await import("./apps/server/src/recap");
    const newcomer = await db.query("INSERT INTO users (name, email) VALUES ('New', 'new@example.test') RETURNING id").get();
    assert.deepEqual(await recapYears(newcomer.id, new Date("2027-11-10T12:00:00Z")), [2027]);
    assert.equal((await app.request("/api/recap?year=2025")).status, 401);

    await app.request("/api/community/settings", { method: "PATCH", headers, body: JSON.stringify({ recapEnabled: false }) });
    assert.equal((await app.request("/api/recap?year=2025", { headers: ada })).status, 404);
    assert.equal((await (await app.request("/api/auth/me", { headers: ada })).json()).recapEnabled, false);
  `,
    ),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the recap opens on 1 November for the current year and closes when the year ends",
  () =>
    withDatabase(`
    import { setSystemTime } from "bun:test";
    ${staffSession}
    import { sessionKey } from "./apps/server/src/secret";
    const member = await db.query("INSERT INTO users (name, email) VALUES ('Ada', 'ada@example.test') RETURNING id").get();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey("ada-token"), member.id, 4070908800);
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    await db.query("INSERT INTO posts (board_id, title, author_name, author_id, created_at) VALUES (?, 'Dark mode', 'Ada', ?, ?)").run(board.id, member.id, Date.parse("2026-03-02T10:00:00Z") / 1000);
    const ada = { Cookie: "sid=ada-token" };
    const on = async (iso, path = "/api/recap") => {
      setSystemTime(new Date(iso));
      const me = await (await app.request("/api/auth/me", { headers: ada })).json();
      const res = await app.request(path, { headers: ada });
      return { open: me.recapYear, status: res.status, body: await res.json() };
    };

    const october = await on("2026-10-31T23:59:59Z");
    assert.equal(october.open, null);
    assert.equal(october.status, 404);
    assert.equal(october.body.error, "Year in review opens on 1 November. Come back then to see your year.");

    const november = await on("2026-11-01T00:00:00Z");
    assert.equal(november.open, 2026);
    assert.equal(november.status, 200);
    assert.equal(november.body.year, 2026);
    assert.equal(november.body.posts, 1);

    const newYear = await on("2027-01-01T00:00:00Z", "/api/recap?year=2026");
    assert.equal(newYear.open, null);
    assert.equal(newYear.status, 404);

    const nextDecember = await on("2027-12-31T23:59:59Z");
    assert.equal(nextDecember.open, 2027);
    assert.equal(nextDecember.body.year, 2027);
    assert.deepEqual(nextDecember.body.years, [2027, 2026]);
    assert.equal((await on("2027-12-31T23:59:59Z", "/api/recap?year=2026")).body.posts, 1);
  `),
  30000,
);
