import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a post loads its comments, history and changelog links side by side, hiding private steps from guests",
  () =>
    withDatabase(`
    ${staffSession}
    await db.exec("UPDATE workspace SET changelog_enabled = 1");
    await db.exec("INSERT INTO workflow_statuses (id, name, icon, color, category, position, private) VALUES ('triage', 'Triage', 'default', '#a8a29e', 'open', 9, 1)");
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const post = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Dark mode', 'Guest') RETURNING id").get(board.id);
    await db.query("INSERT INTO comments (post_id, body, author_name) VALUES (?, 'Yes please', 'Guest')").run(post.id);
    const step = db.query("INSERT INTO status_changes (post_id, status, actor_name, created_at) VALUES (?, ?, 'Staff', ?)");
    await step.run(post.id, "triage", 100);
    await step.run(post.id, "planned", 200);
    const entry = (title, publishedAt) =>
      db.query("INSERT INTO changelog_entries (title, author_name, published_at) VALUES (?, 'Staff', ?) RETURNING id").get(title, publishedAt);
    const shipped = await entry("v1.0.0", Math.floor(Date.now() / 1000) - 60);
    const planned = await entry("v1.1.0", null);
    for (const id of [shipped.id, planned.id]) {
      await db.query("INSERT INTO changelog_posts (entry_id, post_id) VALUES (?, ?)").run(id, post.id);
    }

    const statement = Object.getPrototypeOf(db.query("SELECT 1"));
    const original = { get: statement.get, all: statement.all };
    let running = 0;
    let mostAtOnce = 0;
    for (const name of ["get", "all"]) {
      statement[name] = async function (...args) {
        running++;
        mostAtOnce = Math.max(mostAtOnce, running);
        try {
          return await original[name].apply(this, args);
        } finally {
          running--;
        }
      };
    }
    const guest = await (await app.request("/api/posts/" + post.id)).json();
    Object.assign(statement, original);

    assert.deepEqual(guest.comments.map((comment) => comment.body), ["Yes please"]);
    assert.deepEqual(guest.history.map((change) => change.status), ["planned"]);
    assert.equal(guest.shippedIn.id, shipped.id);
    assert.equal(guest.plannedIn.id, planned.id);
    assert.ok(mostAtOnce >= 3, "ran at most " + mostAtOnce + " lookups at once");

    const staff = await (await app.request("/api/posts/" + post.id, { headers })).json();
    assert.deepEqual(staff.history.map((change) => change.status), ["triage", "planned"]);
  `),
  30000,
);
