import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff plan posts into releases that show on a public timeline once it is on",
  () =>
    withDatabase(
      staffSession +
        `
    const call = async (method, path, body, signedIn = true) => {
      const res = await app.request("/api" + path, {
        method,
        headers: signedIn ? headers : { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
      return { status: res.status, json: await res.json() };
    };
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const post = (title, visibility = "public") =>
      db.query("INSERT INTO posts (board_id, title, author_name, visibility) VALUES (?, ?, 'x', ?) RETURNING id").get(board.id, title, visibility);
    const dark = await post("Dark mode");
    const hidden = await post("Internal tool", "roles");
    const entry = await db.query("INSERT INTO changelog_entries (title, author_name, published_at) VALUES ('December update', 'Staff', 1700000000) RETURNING id").get();
    await db.exec("UPDATE workspace SET changelog_enabled = 1");

    assert.equal((await call("GET", "/releases", undefined, false)).status, 404);

    const next = await call("POST", "/releases", { name: "v2.1", description: "Theme work", targetDate: "2027-01-15" });
    assert.equal(next.status, 201);
    assert.equal(next.json.targetDate, "2027-01-15");
    assert.equal(next.json.releasedAt, null);
    const done = await call("POST", "/releases", { name: "v2.0", released: true, changelogId: entry.id });
    assert.equal(typeof done.json.releasedAt, "number");
    assert.deepEqual(done.json.changelog, { id: entry.id, title: "December update" });
    assert.equal((await call("POST", "/releases", { name: "x", changelogId: 99999 })).status, 400);
    assert.equal((await call("POST", "/releases", { name: "x", targetDate: "soon" })).status, 400);

    assert.equal((await call("PUT", "/posts/" + dark.id + "/release", { releaseId: next.json.id })).status, 200);
    await call("PUT", "/posts/" + hidden.id + "/release", { releaseId: next.json.id });
    assert.equal((await call("PUT", "/posts/" + dark.id + "/release", { releaseId: 99999 })).status, 400);
    assert.equal((await call("PUT", "/posts/" + dark.id + "/release", { releaseId: null }, false)).status, 401);

    const guestBefore = await call("GET", "/posts/" + dark.id + "/release", undefined, false);
    assert.equal(guestBefore.json.release, null);

    await call("PUT", "/releases/settings", { enabled: true });
    const timeline = await call("GET", "/releases", undefined, false);
    assert.equal(timeline.status, 200);
    assert.deepEqual(timeline.json.releases.map((r) => r.name), ["v2.1", "v2.0"]);
    assert.deepEqual(timeline.json.releases[0].posts.map((p) => p.title), ["Dark mode"]);
    assert.equal(timeline.json.releases[0].postCount, 1);
    assert.equal(timeline.json.releases[1].changelog.title, "December update");
    const staffView = await call("GET", "/releases");
    assert.equal(staffView.json.releases[0].postCount, 2);

    const guestPost = await call("GET", "/posts/" + dark.id + "/release", undefined, false);
    assert.equal(guestPost.json.release.name, "v2.1");

    const shipped = await call("PATCH", "/releases/" + next.json.id, { name: "v2.1", released: true });
    assert.equal(typeof shipped.json.releasedAt, "number");
    assert.equal(shipped.json.description, "");

    const old = await call("POST", "/releases", { name: "v1.0", targetDate: "2026-01-10", released: true });
    await db.query("UPDATE releases SET released_at = 1700000000 WHERE id = ?").run(old.json.id);
    const ordered = (await call("GET", "/releases")).json.releases.map((r) => r.name);
    assert.equal(ordered.at(-1), "v1.0");
    await call("DELETE", "/releases/" + old.json.id);

    assert.equal((await call("DELETE", "/releases/" + next.json.id)).status, 200);
    const cleared = await db.query("SELECT release_id FROM posts WHERE id = ?").get(dark.id);
    assert.equal(cleared.release_id, null);
    await db.query("DELETE FROM changelog_entries WHERE id = ?").run(entry.id);
    const orphan = await call("GET", "/releases");
    assert.equal(orphan.json.releases[0].changelog, null);
  `,
    ),
  30000,
);
