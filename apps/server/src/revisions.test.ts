import { expect, test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";
import { ownContentOnly } from "./routes/posts";

const fixture =
  staffSession +
  `
  import { setUserRoles } from "./apps/server/src/roles";
  import { sessionKey } from "./apps/server/src/secret";
  const json = (body) => JSON.stringify(body);
  const send = async (method, path, h, body) => {
    const res = await app.request(path, { method, headers: h, body: body === undefined ? undefined : json(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const account = async (name, permissions) => {
    const user = await db.query("INSERT INTO users (name, email) VALUES (?, ?) RETURNING id").get(name, name + "@example.test");
    if (permissions) {
      const role = await db.query("INSERT INTO roles (name,permissions) VALUES (?,?) RETURNING id")
        .get("Role " + name, json(permissions));
      await setUserRoles(user.id, [role.id]);
    }
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
      .run(sessionKey(token), user.id, Math.floor(Date.now()/1000) + 3600);
    return { id: user.id, headers: { Cookie: "sid=" + token + "; vid=visitor" + user.id + "abcdefghijkl", "Content-Type": "application/json" } };
  };
  const guest = { "Content-Type": "application/json" };
  const count = async (table) => (await db.query("SELECT COUNT(*)::int AS n FROM " + table).get()).n;
  const audits = async (action) => (await db.query("SELECT summary FROM audit_log WHERE action = ? ORDER BY id").all(action)).map((row) => row.summary);
  const author = await account("Author");
  const other = await account("Other");
  const created = await send("POST", "/api/posts", author.headers, { board: "feature-requests", title: "Dark mode", body: "<p>First</p>" });
  assert.equal(created.status, 201);
  const post = created.body.id;
  assert.equal(created.body.editedAt, null);
  const comment = await send("POST", "/api/posts/" + post + "/comments", author.headers, { body: "<p>Hello</p>" });
  assert.equal(comment.status, 201);
  const commentId = comment.body.id;
`;

test("only title and body count as editing your own post", () => {
  expect(ownContentOnly({ title: "New" })).toBe(true);
  expect(ownContentOnly({ body: "<p>x</p>", captchaToken: "t" })).toBe(true);
  expect(ownContentOnly({ title: "New", status: "planned" })).toBe(false);
  expect(ownContentOnly({ tagIds: [1] })).toBe(false);
  expect(ownContentOnly({ captchaToken: "t" })).toBe(false);
  expect(ownContentOnly({})).toBe(false);
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "authors edit their own posts and comments, and each real change keeps the old version",
  () =>
    withDatabase(
      fixture +
        `
    assert.equal((await send("PATCH", "/api/posts/" + post, guest, { title: "Guest" })).status, 401);
    assert.equal((await send("PATCH", "/api/posts/" + post, other.headers, { title: "Other" })).status, 403);
    assert.equal((await send("PATCH", "/api/posts/" + post, author.headers, { status: "planned" })).status, 403);
    assert.equal((await send("PATCH", "/api/posts/" + post, author.headers, { title: "x".repeat(500) })).status, 400);

    const edited = await send("PATCH", "/api/posts/" + post, author.headers, { title: "Dark theme", body: "<p>Second</p><script>alert(1)</script>" });
    assert.equal(edited.status, 200, json(edited.body));
    assert.equal(edited.body.title, "Dark theme");
    assert.ok(!edited.body.body.includes("script"));
    assert.ok(edited.body.editedAt > 0);
    assert.equal(await count("post_revisions"), 1);

    assert.equal((await send("PATCH", "/api/posts/" + post, author.headers, { title: "Dark theme" })).status, 200);
    assert.equal(await count("post_revisions"), 1);

    const searched = await send("GET", "/api/posts?q=theme", other.headers);
    assert.deepEqual(searched.body.map((item) => item.id), [post]);

    const history = await send("GET", "/api/posts/" + post + "/revisions", other.headers);
    assert.equal(history.status, 200);
    assert.deepEqual(history.body.versions.map((v) => [v.current, v.title, v.authorName]), [
      [true, "Dark theme", "Author"],
      [false, "Dark mode", "Author"],
    ]);
    assert.equal(history.body.versions[1].body, "<p>First</p>");
    assert.equal((await send("GET", "/api/posts/" + post + "/revisions", guest)).status, 200);

    assert.equal((await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, guest, { body: "<p>Guest</p>" })).status, 401);
    assert.equal((await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, other.headers, { body: "<p>Other</p>" })).status, 403);
    assert.equal((await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, author.headers, { body: "<p></p>" })).status, 400);
    const fixed = await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, author.headers, { body: "<p>Hello again</p>" });
    assert.equal(fixed.status, 200, json(fixed.body));
    assert.ok(fixed.body.editedAt > 0);
    assert.equal((await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, author.headers, { body: "<p>Hello again</p>" })).status, 200);
    assert.equal(await count("comment_revisions"), 1);
    const detail = await send("GET", "/api/posts/" + post, other.headers);
    assert.ok(detail.body.editedAt > 0);
    assert.ok(detail.body.comments[0].editedAt > 0);
    const commentHistory = await send("GET", "/api/posts/" + post + "/comments/" + commentId + "/revisions", other.headers);
    assert.deepEqual(commentHistory.body.versions.map((v) => v.body), ["<p>Hello again</p>", "<p>Hello</p>"]);
    assert.equal((await send("GET", "/api/posts/" + post + "/comments/999999/revisions", other.headers)).status, 404);

    assert.deepEqual(await audits("post.edited"), []);
    assert.deepEqual(await audits("post.comment_edited"), []);
    const staffEdit = await send("PATCH", "/api/posts/" + post, headers, { title: "Dark theme for all" });
    assert.equal(staffEdit.status, 200);
    assert.deepEqual(await audits("post.edited"), ["Edited post “Dark theme”"]);
    const staffComment = await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, headers, { body: "<p>Tidied</p>" });
    assert.equal(staffComment.status, 200);
    assert.equal((await audits("post.comment_edited")).length, 1);
    const versions = (await send("GET", "/api/posts/" + post + "/revisions", guest)).body.versions;
    assert.deepEqual(versions.map((v) => v.authorName), ["Staff", "Author", "Author"]);

    await db.exec("UPDATE workspace SET captcha_comments = 1, captcha_posts = 1");
    assert.equal((await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, author.headers, { body: "<p>Spam</p>" })).status, 400);
    assert.equal((await send("PATCH", "/api/posts/" + post, author.headers, { body: "<p>Spam</p>" })).status, 400);
    assert.equal((await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, headers, { body: "<p>Staff</p>" })).status, 200);
    await db.exec("UPDATE workspace SET captcha_comments = 0, captcha_posts = 0");

    assert.equal((await send("POST", "/api/posts/" + post + "/archive", headers, { archived: true })).status, 200);
    assert.equal((await send("PATCH", "/api/posts/" + post, author.headers, { title: "Archived edit" })).status, 403);
    assert.equal((await send("PATCH", "/api/posts/" + post, headers, { title: "Staff archived edit" })).status, 200);
    assert.equal((await send("POST", "/api/posts/" + post + "/archive", headers, { archived: false })).status, 200);

    await db.query("UPDATE users SET suspended = 1 WHERE id = ?").run(author.id);
    assert.equal((await send("PATCH", "/api/posts/" + post, author.headers, { title: "Suspended" })).status, 403);
    assert.equal((await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, author.headers, { body: "<p>Suspended</p>" })).status, 403);
    await db.query("UPDATE users SET suspended = 0 WHERE id = ?").run(author.id);

    const second = (await send("POST", "/api/posts", author.headers, { board: "feature-requests", title: "Duplicate" })).body.id;
    assert.equal((await send("PATCH", "/api/posts/" + second, author.headers, { title: "Duplicate idea" })).status, 200);
    assert.equal(await count("post_revisions"), 4);
    assert.equal((await send("POST", "/api/posts/" + second + "/merge", headers, { targetId: post })).status, 200);
    assert.equal((await send("PATCH", "/api/posts/" + second, author.headers, { title: "Merged edit" })).status, 404);
    assert.equal(await count("post_revisions"), 3);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "history follows post visibility and only manage_posts can delete a version",
  () =>
    withDatabase(
      fixture +
        `
    const triager = await account("Triager", ["dashboard", "change_post_status"]);
    assert.equal((await send("PATCH", "/api/posts/" + post, author.headers, { body: "<p>Phone 07700 900000</p>" })).status, 200);
    assert.equal((await send("PATCH", "/api/posts/" + post, author.headers, { body: "<p>No number</p>" })).status, 200);
    assert.equal((await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, author.headers, { body: "<p>Edited</p>" })).status, 200);
    const versions = (await send("GET", "/api/posts/" + post + "/revisions", other.headers)).body.versions;
    assert.equal(versions.length, 3);
    const leaked = versions.find((v) => v.body.includes("07700"));

    assert.equal((await send("DELETE", "/api/posts/" + post + "/revisions/" + leaked.id, guest)).status, 401);
    assert.equal((await send("DELETE", "/api/posts/" + post + "/revisions/" + leaked.id, author.headers)).status, 403);
    assert.equal((await send("DELETE", "/api/posts/" + post + "/revisions/" + leaked.id, triager.headers)).status, 403);
    assert.equal((await send("DELETE", "/api/posts/" + post + "/revisions/" + leaked.id, headers)).status, 200);
    assert.equal((await send("DELETE", "/api/posts/" + post + "/revisions/" + leaked.id, headers)).status, 404);
    const after = (await send("GET", "/api/posts/" + post + "/revisions", other.headers)).body.versions;
    assert.ok(after.every((v) => !v.body.includes("07700")));
    assert.equal(after.length, 2);
    assert.deepEqual(await audits("post.revision_deleted"), ["Deleted an earlier version of post “Dark mode”"]);

    const commentRevision = (await db.query("SELECT id FROM comment_revisions").get()).id;
    const otherPost = (await send("POST", "/api/posts", other.headers, { board: "feature-requests", title: "Other post" })).body.id;
    assert.equal((await send("DELETE", "/api/posts/" + otherPost + "/comments/" + commentId + "/revisions/" + commentRevision, headers)).status, 404);
    assert.equal((await send("DELETE", "/api/posts/" + post + "/comments/" + commentId + "/revisions/" + commentRevision, author.headers)).status, 403);
    assert.equal((await send("DELETE", "/api/posts/" + post + "/comments/" + commentId + "/revisions/" + commentRevision, headers)).status, 200);
    assert.equal(await count("comment_revisions"), 0);
    assert.equal((await audits("post.revision_deleted")).length, 2);

    assert.equal((await send("PUT", "/api/posts/" + post + "/visibility", headers, { visibility: "staff" })).status, 200);
    assert.equal((await send("GET", "/api/posts/" + post + "/revisions", other.headers)).status, 404);
    assert.equal((await send("GET", "/api/posts/" + post + "/revisions", guest)).status, 404);
    assert.equal((await send("GET", "/api/posts/" + post + "/comments/" + commentId + "/revisions", other.headers)).status, 404);
    assert.equal((await send("PATCH", "/api/posts/" + post, author.headers, { title: "Hidden" })).status, 404);
    assert.equal((await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, author.headers, { body: "<p>Hidden</p>" })).status, 404);
    assert.equal((await send("GET", "/api/posts/" + post + "/revisions", headers)).status, 200);

    assert.equal((await send("PATCH", "/api/posts/" + post + "/comments/" + commentId, headers, { body: "<p>Again</p>" })).status, 200);
    assert.equal(await count("comment_revisions"), 1);
    assert.equal((await send("DELETE", "/api/posts/" + post + "/comments/" + commentId, headers)).status, 200);
    assert.equal(await count("comment_revisions"), 0);
    assert.equal((await send("DELETE", "/api/posts/" + post, headers)).status, 200);
    assert.equal(await count("post_revisions"), 0);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "edits notify newly mentioned people once and resend nothing else",
  () =>
    withDatabase(
      fixture +
        `
    const reader = await account("Reader");
    const late = await account("Late");
    const mention = (person, label) => '<span data-mention="' + person.id + '" contenteditable="false">@' + label + '</span>';
    const noticed = async (person) =>
      (await db.query("SELECT kind FROM notifications WHERE user_id = ? ORDER BY id").all(person.id)).map((row) => row.kind);
    const settle = async () => {
      let seen = await count("notifications");
      for (let i = 0; i < 20; i++) {
        await Bun.sleep(25);
        const now = await count("notifications");
        if (now !== seen) {
          seen = now;
          i = 0;
        }
      }
    };
    const said = await send("POST", "/api/posts/" + post + "/comments", other.headers, { body: "<p>Hi " + mention(reader, "Reader") + "</p>" });
    assert.equal(said.status, 201);
    await settle();
    assert.deepEqual(await noticed(reader), ["mention"]);
    const total = await count("notifications");
    const edit = (body) => send("PATCH", "/api/posts/" + post + "/comments/" + said.body.id, other.headers, { body });

    assert.equal((await edit("<p>Hello " + mention(reader, "Reader") + "</p>")).status, 200);
    await settle();
    assert.equal(await count("notifications"), total);

    assert.equal((await edit("<p>Hello " + mention(reader, "Reader") + " and " + mention(late, "Late") + "</p>")).status, 200);
    await settle();
    assert.deepEqual(await noticed(late), ["mention"]);
    assert.deepEqual(await noticed(reader), ["mention"]);
    assert.equal(await count("notifications"), total + 1);

    assert.equal((await edit("<p>Just " + mention(reader, "Reader") + "</p>")).status, 200);
    assert.equal((await edit("<p>Back " + mention(late, "Late") + "</p>")).status, 200);
    await settle();
    assert.deepEqual(await noticed(late), ["mention"]);
    assert.equal(await count("notifications"), total + 1);

    assert.equal((await send("PATCH", "/api/posts/" + post, author.headers, { title: "Renamed", body: "<p>" + mention(late, "Late") + "</p>" })).status, 200);
    await settle();
    assert.equal(await count("notifications"), total + 1);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "API keys can edit and read history, and backups keep revisions",
  () =>
    withDatabase(
      fixture +
        `
    import { hashSecret } from "./apps/server/src/secret";
    const staffId = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;
    const key = async (permissions) => {
      const token = "uc_" + crypto.randomUUID().replaceAll("-", "");
      await db.query("INSERT INTO api_keys (user_id, name, key_hash, prefix, permissions) VALUES (?,?,?,?,?)")
        .run(staffId, "Key", hashSecret(token), token.slice(0, 8), json(permissions));
      return { Authorization: "Bearer " + token, "Content-Type": "application/json" };
    };
    const editor = await key(["dashboard", "manage_posts"]);
    const viewer = await key(["dashboard"]);
    assert.equal((await send("PATCH", "/api/v1/posts/" + post + "/comments/" + commentId, viewer, { body: "<p>No</p>" })).status, 403);
    const edited = await send("PATCH", "/api/v1/posts/" + post + "/comments/" + commentId, editor, { body: "<p>By key</p>" });
    assert.equal(edited.status, 200, json(edited.body));
    assert.equal((await send("PATCH", "/api/v1/posts/" + post, editor, { title: "Key title" })).status, 200);
    const history = await send("GET", "/api/v1/posts/" + post + "/revisions", viewer);
    assert.equal(history.status, 200);
    assert.equal(history.body.versions.length, 2);
    const comments = await send("GET", "/api/v1/posts/" + post + "/comments/" + commentId + "/revisions", viewer);
    assert.equal(comments.body.versions.length, 2);

    const doc = await (await app.request("/api/backup", { headers })).text();
    const parsed = JSON.parse(doc);
    assert.equal(parsed.tables.post_revisions.length, 1);
    assert.equal(parsed.tables.post_revisions[0].title, "Dark mode");
    assert.equal(parsed.tables.comment_revisions[0].body, "<p>Hello</p>");
    assert.ok(parsed.tables.posts[0].edited_at > 0);
    await db.exec("DELETE FROM post_revisions; DELETE FROM comment_revisions");
    const restored = await app.request("/api/backup/restore?replace=true", { method: "POST", headers: { Cookie: headers.Cookie }, body: doc });
    assert.equal(restored.status, 200, await restored.clone().text());
    assert.equal(await count("post_revisions"), 1);
    assert.equal(await count("comment_revisions"), 1);
    const back = await send("GET", "/api/posts/" + post + "/revisions", headers);
    assert.deepEqual(back.body.versions.map((v) => v.title), ["Key title", "Dark mode"]);

    const revision = (await db.query("SELECT id FROM post_revisions").get()).id;
    const editor2 = await key(["dashboard", "manage_posts"]);
    assert.equal((await send("DELETE", "/api/v1/posts/" + post + "/revisions/" + revision, viewer)).status, 403);
    assert.equal((await send("DELETE", "/api/v1/posts/" + post + "/revisions/" + revision, editor2)).status, 200);
  `,
    ),
);
