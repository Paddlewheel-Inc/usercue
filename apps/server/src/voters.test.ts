import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "voters show the newest twelve named people and count everyone else",
  () =>
    withDatabase(`
    import { app } from "./apps/server/src/app";
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const post = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Idea', 'Someone') RETURNING id").get(board.id);
    const vote = db.query("INSERT INTO votes (post_id, voter_id, user_id, created_at) VALUES (?, ?, ?, ?)");
    let at = 1000;
    for (let i = 1; i <= 14; i++) {
      const user = await db.query("INSERT INTO users (name, email, avatar_url) VALUES (?, ?, ?) RETURNING id")
        .get("Member " + i, "member" + i + "@example.test", i % 2 ? "/avatar" + i + ".png" : "");
      await vote.run(post.id, "member-" + i, user.id, at++);
    }
    await db.query("INSERT INTO identities (visitor_id, provider, subject, name) VALUES ('guest-named', 'github', '1', 'Guest With Name')").run();
    await vote.run(post.id, "guest-named", null, at++);
    await vote.run(post.id, "guest-a", null, at++);
    await vote.run(post.id, "guest-b", null, at++);
    const blank = await db.query("INSERT INTO users (name, email) VALUES ('', 'blank@example.test') RETURNING id").get();
    await vote.run(post.id, "blank", blank.id, at++);
    const other = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Other', 'Someone') RETURNING id").get(board.id);
    await vote.run(other.id, "member-1", null, at++);

    const statement = Object.getPrototypeOf(db.query("SELECT 1"));
    const all = statement.all;
    let mostRows = 0;
    statement.all = async function (...args) {
      const rows = await all.apply(this, args);
      mostRows = Math.max(mostRows, rows.length);
      return rows;
    };
    const response = await app.request("/api/posts/" + post.id + "/voters");
    statement.all = all;
    assert.equal(response.status, 200);
    assert.ok(mostRows <= 12, "loaded " + mostRows + " voters to show twelve");
    const body = await response.json();
    assert.equal(body.total, 18);
    assert.equal(body.anonymous, 3);
    assert.deepEqual(body.people, [
      { name: "Guest With Name", avatarUrl: null },
      ...[14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4].map((i) => ({
        name: "Member " + i,
        avatarUrl: i % 2 ? "/avatar" + i + ".png" : null,
      })),
    ]);

    const empty = await (await app.request("/api/posts/" + other.id + "/voters")).json();
    assert.deepEqual(empty, { total: 1, anonymous: 1, people: [] });
    assert.equal((await app.request("/api/posts/999999/voters")).status, 404);
  `),
);
