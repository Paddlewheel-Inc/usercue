import { expect, test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";
import { isOddPostId, postPathId } from "./visibility";

test("finds the post id in post paths", () => {
  expect(postPathId("/api/posts/12")).toBe(12);
  expect(postPathId("/api/v1/posts/12/comments")).toBe(12);
  expect(postPathId("/api/posts/similar")).toBeNull();
  expect(postPathId("/api/posts")).toBeNull();
  expect(postPathId("/api/posts/99999999999")).toBeNull();
});

test("spots post ids written in another number form", () => {
  for (const odd of ["+12", "12.0", "1.2e1", "0xc", "%2B12", "%2012", "000000000012"]) {
    expect(isOddPostId(`/api/posts/${odd}/vote`)).toBe(true);
    expect(isOddPostId(`/api/v1/posts/${odd}`)).toBe(true);
  }
  expect(isOddPostId("/api/posts/12")).toBe(false);
  expect(isOddPostId("/api/posts/similar")).toBe(false);
  expect(isOddPostId("/api/posts/counts")).toBe(false);
  expect(isOddPostId("/api/posts")).toBe(false);
  expect(isOddPostId("/api/posts/%E0%A4%A")).toBe(false);
});

const fixture =
  staffSession +
  `
  import { LIVE_PATH } from "@usercue/shared";
  import { setUserRoles } from "./apps/server/src/roles";
  import { hashSecret, sessionKey } from "./apps/server/src/secret";
  import { exportBackup } from "./apps/server/src/backup";
  import { ogPost } from "./apps/server/src/og";
  import { liveSocket, serveLive } from "./apps/server/src/live";
  const json = (body) => JSON.stringify(body);
  const call = (path, h, init = {}) => app.request(path, { ...init, headers: { ...h, ...(init.headers ?? {}) } });
  const get = async (path, h) => {
    const res = await call(path, h);
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const send = async (method, path, h, body) => {
    const res = await call(path, h, { method, body: body === undefined ? undefined : json(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const role = async (name, permissions = []) =>
    (await db.query("INSERT INTO roles (name,permissions) VALUES (?,?) RETURNING id").get(name, json(permissions))).id;
  const account = async (name, roleIds) => {
    const user = await db.query("INSERT INTO users (name, email) VALUES (?, ?) RETURNING id").get(name, name + "@example.test");
    await setUserRoles(user.id, roleIds);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
      .run(sessionKey(token), user.id, Math.floor(Date.now()/1000) + 3600);
    return { id: user.id, headers: { Cookie: "sid=" + token, "Content-Type": "application/json" } };
  };
  const apiKey = async (userId, permissions) => {
    const token = "uc_" + crypto.randomUUID().replaceAll("-", "");
    await db.query("INSERT INTO api_keys (user_id, name, key_hash, prefix, permissions) VALUES (?,?,?,?,?)")
      .run(userId, "Key", hashSecret(token), token.slice(0, 8), json(permissions));
    return { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  };
  const guest = { "Content-Type": "application/json" };
  const insiders = await role("Insiders");
  const others = await role("Others");
  const memberRole = (await db.query("SELECT id FROM roles WHERE key = 'member'").get()).id;
  const staffUser = (await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get()).id;
  const member = await account("Mia", [memberRole]);
  const insider = await account("Ian", [memberRole, insiders]);
  const outsider = await account("Ola", [others]);

  const board = async (name, visibility, roleIds = []) => {
    const created = await send("POST", "/api/boards", headers, { name });
    assert.equal(created.status, 201);
    if (visibility !== "public") {
      const set = await send("PUT", "/api/boards/" + created.body.slug + "/visibility", headers, { visibility, roleIds });
      assert.equal(set.status, 200, JSON.stringify(set.body));
    }
    return created.body.slug;
  };
  const secretBoard = await board("Secret", "roles", [insiders]);
  const membersBoard = await board("Members", "members");
  const post = async (title, boardSlug, h = headers, extra = {}) => {
    const res = await send("POST", "/api/posts", h, { title, body: "", board: boardSlug, ...extra });
    assert.equal(res.status, 201, title + " " + JSON.stringify(res.body));
    return res.body.id;
  };
  const publicPost = await post("Public idea about roadmap", "feature-requests");
  const staffPost = await post("Hidden roadmap item", "feature-requests", headers, { visibility: "staff" });
  const rolePost = await post("Insider roadmap plan", "feature-requests", headers, { visibility: "roles", roleIds: [insiders] });
  const secretPost = await post("Secret board roadmap", secretBoard);
  const membersPost = await post("Members roadmap topic", membersBoard);
  const hidden = { staffPost, rolePost, secretPost, membersPost };
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "hidden boards and posts stay out of every read path",
  () =>
    withDatabase(
      fixture +
        `
  const ids = (list) => list.map((p) => p.id);
  const viewers = {
    guest: { h: guest, sees: [publicPost] },
    member: { h: member.headers, sees: [publicPost, membersPost] },
    outsider: { h: outsider.headers, sees: [publicPost, membersPost] },
    insider: { h: insider.headers, sees: [publicPost, rolePost, secretPost, membersPost] },
    staff: { h: headers, sees: [publicPost, staffPost, rolePost, secretPost, membersPost] },
    memberKey: { h: await apiKey(member.id, []), sees: [publicPost, membersPost], v1: true },
    insiderKey: { h: await apiKey(insider.id, []), sees: [publicPost, rolePost, secretPost, membersPost], v1: true },
    staffKeyNoDashboard: { h: await apiKey(staffUser, ["manage_posts"]), sees: [publicPost, membersPost], v1: true },
    staffKey: { h: await apiKey(staffUser, ["dashboard"]), sees: [publicPost, staffPost, rolePost, secretPost, membersPost], v1: true },
  };

  await db.exec("UPDATE workspace SET changelog_enabled = 1 WHERE id = 1");
  const comment = await send("POST", "/api/posts/" + staffPost + "/comments", headers, { body: "<p>Internal note</p>" });
  assert.equal(comment.status, 201);
  const entry = await send("POST", "/api/changelog", headers, {
    title: "Shipped things", body: "<p>Done</p>", postIds: [publicPost, staffPost, secretPost],
  });
  assert.equal(entry.status, 201, JSON.stringify(entry.body));

  for (const [name, viewer] of Object.entries(viewers)) {
    const base = viewer.v1 ? "/api/v1" : "/api";
    const h = viewer.h;
    const sees = new Set(viewer.sees);
    const label = (what) => name + ": " + what;

    const list = await get(base + "/posts?limit=100", h);
    assert.equal(list.status, 200, label("list"));
    assert.deepEqual(ids(list.body).sort(), [...sees].sort(), label("list"));

    const search = await get(base + "/posts?q=roadmap&limit=100", h);
    assert.deepEqual(ids(search.body).sort(), [...sees].sort(), label("search"));
    const shouted = await get(base + "/posts?q=ROADMAP&limit=100", h);
    assert.deepEqual(ids(shouted.body).sort(), [...sees].sort(), label("search ignores case"));

    const counts = await get(base + "/posts/counts", h);
    assert.equal(counts.body.open, sees.size, label("counts"));

    const authors = await get(base + "/posts/authors", h);
    assert.equal(authors.status, 200, label("authors"));

    const similar = await get(base + "/posts/similar?q=roadmap", h);
    for (const item of similar.body.posts) assert.ok(sees.has(item.id), label("similar " + item.id));

    const boards = await get(base + "/boards", h);
    const slugs = boards.body.map((b) => b.slug);
    assert.equal(slugs.includes(secretBoard), sees.has(secretPost), label("secret board listed"));
    assert.equal(slugs.includes(membersBoard), sees.has(membersPost), label("members board listed"));
    assert.equal((await get(base + "/boards/" + secretBoard + "/form", h)).status, sees.has(secretPost) ? 200 : 404, label("form"));

    for (const [kind, id] of Object.entries(hidden)) {
      const allowed = sees.has(id);
      const want = allowed ? 200 : 404;
      const page = await get(base + "/posts/" + id, h);
      assert.equal(page.status, want, label("page " + kind));
      if (!allowed) assert.equal(JSON.stringify(page.body).includes("roadmap"), false, label("leak " + kind));
      assert.equal((await get(base + "/posts/" + id + "/voters", h)).status, want, label("voters " + kind));
      assert.equal((await get(base + "/posts/" + id + "/github", h)).status, want, label("github " + kind));
      assert.equal((await get(base + "/posts/" + id + "/follow", h)).status, allowed ? 200 : 404, label("follow " + kind));
      if (!allowed) {
        for (const odd of ["+" + id, id + ".0", "%2B" + id, "000000000" + id]) {
          assert.equal((await get(base + "/posts/" + odd + "/voters", h)).status, 404, label("odd id " + odd + " " + kind));
          assert.equal((await send("POST", base + "/posts/" + odd + "/vote", h)).status, 404, label("odd vote " + odd + " " + kind));
        }
        assert.equal((await send("POST", base + "/posts/" + id + "/vote", h)).status, 404, label("vote " + kind));
        assert.equal((await send("POST", base + "/posts/" + id + "/comments", h, { body: "hi", name: "Guest" })).status, 404, label("comment " + kind));
        assert.equal((await send("POST", base + "/posts/" + id + "/follow", h, { following: true })).status === 404 || name === "guest", true, label("follow write " + kind));
        if (!viewer.v1) {
          assert.equal((await send("POST", "/api/reports", h, { postId: id, reason: "spam", details: "", name: "Guest" })).status, 404, label("report " + kind));
        }
      }
    }

    if (!viewer.v1) {
      const changelog = await get("/api/changelog", h);
      const linked = changelog.body.entries.find((e) => e.id === entry.body.id).linkedPosts.map((p) => p.id);
      assert.deepEqual(linked.sort(), [publicPost, staffPost, secretPost].filter((id) => sees.has(id)).sort(), label("changelog list"));
      const one = await get("/api/changelog/" + entry.body.id, h);
      assert.deepEqual(one.body.linkedPosts.map((p) => p.id).sort(), linked.sort(), label("changelog entry"));

      const profile = await get("/api/profiles/" + staffUser, h);
      const authored = [publicPost, staffPost, rolePost, secretPost, membersPost].filter((id) => sees.has(id));
      assert.deepEqual(profile.body.posts.map((p) => p.id).sort(), authored.sort(), label("profile posts"));
      assert.equal(profile.body.stats.posts, authored.length, label("profile stats"));
      assert.equal(profile.body.comments.length, sees.has(staffPost) ? 1 : 0, label("profile comments"));
      assert.equal(profile.body.stats.comments, sees.has(staffPost) ? 1 : 0, label("profile comment stats"));
    }
  }

  assert.equal((await send("POST", "/api/posts", guest, { title: "Sneaky", body: "", board: secretBoard, name: "Guest" })).status, 404);
  assert.equal((await send("POST", "/api/posts", member.headers, { title: "Sneaky", body: "", board: secretBoard })).status, 404);
  assert.equal((await send("POST", "/api/posts", insider.headers, { title: "Allowed", body: "", board: secretBoard })).status, 201);
  assert.equal((await send("POST", "/api/posts", member.headers, { title: "Private", body: "", board: "feature-requests", visibility: "staff" })).status, 403);

  for (const id of Object.values(hidden)) {
    assert.equal(await ogPost.get(id), undefined);
    assert.equal((await call("/api/og/post/" + id + ".png", guest)).status, 404);
  }
  assert.ok(await ogPost.get(publicPost));
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "private statuses, notifications, merges, live and backups respect visibility",
  () =>
    withDatabase(
      fixture +
        `
  const status = await send("POST", "/api/workflow", headers, { name: "Investigating", icon: "default", color: "#123456", category: "open", private: true });
  assert.equal(status.status, 201);
  assert.equal(status.body.private, true);
  const guestWorkflow = await get("/api/workflow", guest);
  assert.equal(guestWorkflow.body.some((s) => s.id === status.body.id), false);
  assert.equal((await get("/api/workflow", headers)).body.some((s) => s.id === status.body.id), true);
  assert.equal((await send("PATCH", "/api/posts/" + publicPost, headers, { status: status.body.id })).status, 400);
  assert.equal((await send("PATCH", "/api/posts/" + publicPost, headers, { privateStatus: "planned" })).status, 400);
  const tagged = await send("PATCH", "/api/posts/" + publicPost, headers, { privateStatus: status.body.id });
  assert.equal(tagged.status, 200);
  assert.equal(tagged.body.privateStatus, status.body.id);
  assert.equal(tagged.body.status, "open");
  assert.equal((await get("/api/posts/" + publicPost, guest)).body.privateStatus, null);
  assert.equal((await get("/api/posts/" + publicPost, member.headers)).body.privateStatus, null);
  assert.equal((await get("/api/posts/" + publicPost, headers)).body.privateStatus, status.body.id);
  assert.equal((await get("/api/posts?privateStatus=" + status.body.id, guest)).status, 400);
  assert.equal((await get("/api/posts?status=" + status.body.id, guest)).status, 400);
  assert.deepEqual((await get("/api/posts?privateStatus=" + status.body.id, headers)).body.map((p) => p.id), [publicPost]);
  assert.equal((await get("/api/posts/counts", guest)).body[status.body.id], undefined);
  assert.equal((await send("PATCH", "/api/workflow/" + status.body.id, headers, { name: "Investigating", icon: "default", color: "#123456", private: false })).status, 400);
  assert.equal((await send("PATCH", "/api/workflow/open", headers, { name: "Open", icon: "default", color: "#a8a29e", private: true })).status, 400);
  assert.equal((await send("PATCH", "/api/workflow/planned", headers, { name: "Planned", icon: "default", color: "#0ea5e9", private: true })).status, 200);
  assert.equal((await send("PATCH", "/api/workflow/planned", headers, { name: "Planned", icon: "default", color: "#0ea5e9", private: false })).status, 200);
  assert.deepEqual((await get("/api/posts?visibility=private&limit=100", headers)).body.map((p) => p.id).sort(), Object.values(hidden).sort());

  const followed = await post("Followed then hidden", "feature-requests", member.headers);
  await send("POST", "/api/posts/" + followed + "/follow", insider.headers, { following: true });
  await send("PUT", "/api/posts/" + followed + "/visibility", headers, { visibility: "roles", roleIds: [insiders] });
  await send("POST", "/api/posts/" + followed + "/comments", headers, {
    body: '<p>Update for <span data-mention="' + member.id + '">@Mia</span></p>',
  });
  assert.equal((await send("PATCH", "/api/posts/" + followed, headers, { status: "planned" })).status, 200);
  await Bun.sleep(300);
  const notices = async (userId) => (await db.query("SELECT kind, path FROM notifications WHERE user_id = ?").all(userId));
  assert.equal((await notices(member.id)).length, 0, "author lost access");
  assert.ok((await notices(insider.id)).length >= 1, "insider still told");
  const deliveries = await db.query("SELECT user_id FROM announcement_deliveries WHERE post_id = ?").all(followed);
  assert.equal(deliveries.some((d) => d.user_id === member.id), false);
  await db.query("INSERT INTO notifications (user_id, kind, actor_name, title, excerpt, path) VALUES (?, 'status', '', 'Old', '', ?)")
    .run(member.id, "/post/" + followed);
  const inbox = await get("/api/notifications", member.headers);
  assert.equal(inbox.body.items.length, 0);
  assert.equal(inbox.body.unread, 0);
  await send("PUT", "/api/posts/" + followed + "/visibility", headers, { visibility: "public" });
  assert.equal((await get("/api/notifications", member.headers)).body.items.length, 1);
  assert.equal((await get("/api/posts/" + followed + "/visibility", headers)).body.visibility, "public");
  assert.equal((await send("PUT", "/api/posts/" + followed + "/visibility", member.headers, { visibility: "staff" })).status, 403);
  assert.equal((await send("PUT", "/api/posts/" + followed + "/visibility", headers, { visibility: "roles", roleIds: [] })).status, 400);

  assert.equal((await send("POST", "/api/posts/" + staffPost + "/merge", headers, { targetId: publicPost })).status, 400);
  assert.equal((await send("POST", "/api/posts/" + rolePost + "/merge", headers, { targetId: staffPost })).status, 200);
  assert.equal((await get("/api/posts/" + rolePost, insider.headers)).status, 404);
  assert.equal((await get("/api/posts/" + rolePost, headers)).body.id, staffPost);
  assert.equal((await send("POST", "/api/posts/" + publicPost + "/merge", headers, { targetId: secretPost })).status, 200);

  const doc = (await exportBackup(false)).document;
  assert.ok(doc.tables.board_view_roles.some((r) => r.role_id === insiders));
  assert.ok(doc.tables.posts.some((r) => r.visibility === "staff"));
  assert.ok(doc.tables.workflow_statuses.some((r) => r.private === 1));
  assert.ok("private_status" in doc.tables.posts[0]);
  assert.ok(Array.isArray(doc.tables.post_view_roles));

  await Bun.sleep(1200);
  const server = Bun.serve({ port: 0, fetch: serveLive(app.fetch), websocket: liveSocket });
  try {
    const socket = new WebSocket(new URL(LIVE_PATH, server.url.href.replace("http", "ws")));
    const messages = [];
    socket.onmessage = (event) => messages.push(String(event.data));
    await new Promise((resolve) => { socket.onopen = resolve; });
    const at = (path) => new URL(path, server.url);
    await fetch(at("/api/posts/" + staffPost + "/comments"), { method: "POST", headers, body: json({ body: "<p>Quiet</p>" }) });
    await fetch(at("/api/posts"), { method: "POST", headers, body: json({ title: "Quiet new", body: "", board: "feature-requests", visibility: "staff" }) });
    await Bun.sleep(300);
    assert.deepEqual(messages, [], "guest socket heard a private change");
    await fetch(at("/api/posts"), { method: "POST", headers, body: json({ title: "Loud new", body: "", board: "feature-requests" }) });
    await Bun.sleep(300);
    assert.deepEqual(messages, [json({ area: "posts" })]);
    socket.close();
  } finally {
    server.stop(true);
  }
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the comments list only returns comments on posts the key can see",
  () =>
    withDatabase(
      fixture +
        `
  const posts = { publicPost, staffPost, rolePost, secretPost, membersPost };
  for (const [kind, id] of Object.entries(posts)) {
    const res = await send("POST", "/api/posts/" + id + "/comments", headers, { body: "<p>Note on " + kind + "</p>" });
    assert.equal(res.status, 201, kind);
  }
  const viewers = {
    memberKey: { h: await apiKey(member.id, []), sees: [publicPost, membersPost] },
    insiderKey: { h: await apiKey(insider.id, []), sees: [publicPost, rolePost, secretPost, membersPost] },
    outsiderKey: { h: await apiKey(outsider.id, []), sees: [publicPost, membersPost] },
    staffKeyNoDashboard: { h: await apiKey(staffUser, ["manage_posts"]), sees: [publicPost, membersPost] },
    staffKey: { h: await apiKey(staffUser, ["dashboard"]), sees: Object.values(posts) },
  };
  assert.equal((await get("/api/v1/comments", guest)).status, 401);
  for (const [name, viewer] of Object.entries(viewers)) {
    const list = await get("/api/v1/comments", viewer.h);
    assert.equal(list.status, 200, name);
    assert.deepEqual(list.body.map((c) => c.postId).sort(), [...viewer.sees].sort(), name);
    for (const id of Object.values(posts)) {
      const one = await get("/api/v1/comments?postId=" + id, viewer.h);
      assert.equal(one.body.length, viewer.sees.includes(id) ? 1 : 0, name + " post " + id);
    }
  }

  const all = (await get("/api/v1/comments", viewers.staffKey.h)).body;
  assert.equal((await get("/api/v1/comments?limit=2", viewers.staffKey.h)).body.length, 2);
  assert.deepEqual(
    (await get("/api/v1/comments?limit=2&offset=2", viewers.staffKey.h)).body.map((c) => c.id),
    all.slice(2, 4).map((c) => c.id),
  );
  assert.equal((await get("/api/v1/comments?authorId=" + staffUser, viewers.staffKey.h)).body.length, 5);
  assert.equal((await get("/api/v1/comments?authorId=" + member.id, viewers.staffKey.h)).body.length, 0);
  assert.equal((await get("/api/v1/comments?since=" + (Math.floor(Date.now() / 1000) + 3600), viewers.staffKey.h)).body.length, 0);
  assert.equal((await get("/api/v1/comments?limit=0", viewers.staffKey.h)).status, 400);
  `,
    ),
);
