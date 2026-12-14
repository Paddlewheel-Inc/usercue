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
    await post("This year", member.id, "2026-02-01T10:00:00Z");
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
    assert.deepEqual(await recapYears(newcomer.id, new Date("2027-11-10T12:00:00Z")), []);
    assert.deepEqual(await recapYears(member.id, new Date("2027-03-01T12:00:00Z")), [2026, 2025, 2024]);
    assert.equal((await app.request("/api/recap?year=2025")).status, 401);

    await app.request("/api/community/settings", { method: "PATCH", headers, body: JSON.stringify({ recapEnabled: false }) });
    assert.equal((await app.request("/api/recap?year=2025", { headers: ada })).status, 404);
    assert.equal((await (await app.request("/api/auth/me", { headers: ada })).json()).recapEnabled, false);
  `,
    ),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "this year's recap opens on 1 November and closes when the year ends, while earlier years stay open",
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
    const dark = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Dark', 'Staff') RETURNING id").get(board.id);
    await db.query("INSERT INTO votes (post_id, voter_id, user_id, created_at) VALUES (?, 'ada-2027', ?, ?)").run(dark.id, member.id, Date.parse("2027-06-01T10:00:00Z") / 1000);
    const on = async (iso, path = "/api/recap", headers = ada) => {
      setSystemTime(new Date(iso));
      const me = await (await app.request("/api/auth/me", { headers })).json();
      const res = await app.request(path, { headers });
      return { open: me.recapYear, has: me.hasRecap, past: me.recapPastYear, status: res.status, body: await res.json() };
    };

    const october = await on("2026-10-31T23:59:59Z");
    assert.equal(october.open, null);
    assert.equal(october.past, null);
    assert.equal(october.status, 404);
    assert.equal(october.body.error, "Year in review opens on 1 November. Come back then to see your year.");

    const november = await on("2026-11-01T00:00:00Z");
    assert.equal(november.open, 2026);
    assert.equal(november.has, true);
    assert.equal(november.status, 200);
    assert.equal(november.body.year, 2026);
    assert.equal(november.body.posts, 1);

    const newYear = await on("2027-01-01T00:00:00Z", "/api/recap?year=2026");
    assert.equal(newYear.open, null);
    assert.equal(newYear.past, 2026);
    assert.equal(newYear.status, 200);
    assert.equal(newYear.body.posts, 1);
    const march = await on("2027-03-01T12:00:00Z");
    assert.equal(march.status, 200);
    assert.equal(march.body.year, 2026);
    assert.deepEqual(march.body.years, [2026]);
    assert.equal((await on("2027-03-01T12:00:00Z", "/api/recap?year=2027")).status, 404);

    const nextDecember = await on("2027-12-31T23:59:59Z");
    assert.equal(nextDecember.open, 2027);
    assert.equal(nextDecember.has, true);
    assert.equal(nextDecember.body.year, 2027);
    assert.deepEqual(nextDecember.body.years, [2027, 2026]);
    assert.equal((await on("2027-12-31T23:59:59Z", "/api/recap?year=2026")).body.posts, 1);

    const person = async (name, token) => {
      const user = await db.query("INSERT INTO users (name, email) VALUES (?, ?) RETURNING id").get(name, token + "@example.test");
      await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), user.id, 4070908800);
      return { id: user.id, headers: { Cookie: "sid=" + token } };
    };
    const late = await person("Neo", "neo-token");
    await db.query("INSERT INTO comments (post_id, author_name, author_id, body, created_at) VALUES (?, 'Neo', ?, 'Hi', ?)").run(dark.id, late.id, Date.parse("2026-11-05T10:00:00Z") / 1000);
    const quiet = await person("Quinn", "quinn-token");
    for (const someone of [late, quiet]) {
      const result = await on("2026-11-20T12:00:00Z", "/api/recap", someone.headers);
      assert.equal(result.open, 2026);
      assert.equal(result.has, false);
      assert.equal(result.status, 404);
      assert.equal(result.body.error, "There's no recap for you this year. Recaps are for people who shared, voted or commented before 1 November. Take part next year to get one.");
      assert.equal((await on("2026-11-20T12:00:00Z", "/api/recap?year=2025", someone.headers)).status, 404);
    }
    const lateNextYear = await on("2027-11-20T12:00:00Z", "/api/recap", late.headers);
    assert.equal(lateNextYear.has, false);
    assert.equal(lateNextYear.past, 2026);
    assert.equal(lateNextYear.body.year, 2026);

    const lastYearOnly = await person("Rae", "rae-token");
    await db.query("INSERT INTO posts (board_id, title, author_name, author_id, created_at) VALUES (?, 'Old', 'Rae', ?, ?)").run(board.id, lastYearOnly.id, Date.parse("2025-06-01T10:00:00Z") / 1000);
    const december = await on("2026-12-10T12:00:00Z", "/api/recap", lastYearOnly.headers);
    assert.equal(december.open, 2026);
    assert.equal(december.has, false);
    assert.equal(december.past, 2025);
    assert.equal(december.status, 200);
    assert.equal(december.body.year, 2025);
    assert.deepEqual(december.body.years, [2025]);
    assert.equal(december.body.posts, 1);
    assert.equal((await on("2026-12-10T12:00:00Z", "/api/recap?year=2026", lastYearOnly.headers)).status, 404);
    assert.equal((await on("2026-06-10T12:00:00Z", "/api/recap?year=2025", lastYearOnly.headers)).status, 200);
    const twoYearsOn = await on("2027-03-01T12:00:00Z", "/api/recap", lastYearOnly.headers);
    assert.equal(twoYearsOn.past, 2025);
    assert.equal(twoYearsOn.body.year, 2025);
    assert.deepEqual(twoYearsOn.body.years, [2025]);
  `),
  30000,
);
