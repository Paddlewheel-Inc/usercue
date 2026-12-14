import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const run = test.skipIf(!process.env.TEST_DATABASE_URL);

const setup = `
  import { memberRoleId, staffRoleId, setUserRoles } from "./apps/server/src/roles";
  import { sessionKey } from "./apps/server/src/secret";
  const createAccount = async (name, role) => {
    const user = await db.query("INSERT INTO users (name, email) VALUES (?, ?) RETURNING id")
      .get(name, name.toLowerCase().replaceAll(" ", ".") + "@example.test");
    await setUserRoles(user.id, [role]);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
      .run(sessionKey(token), user.id, Math.floor(Date.now() / 1000) + 3600);
    return { id: user.id, headers: { Cookie: "sid=" + token, "Content-Type": "application/json" } };
  };
  await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas')").run();
  const created = await app.request("/api/posts", { method: "POST", headers,
    body: JSON.stringify({ board: "ideas", title: "Dark mode", body: "<p>Please</p>" }) });
  assert.equal(created.status, 201, await created.clone().text());
  const postId = (await created.json()).id;
  const follower = await createAccount("Fran Follower", await memberRoleId());
  await db.query("INSERT INTO post_followers (post_id, user_id, following, source) VALUES (?, ?, 1, 'manual')")
    .run(postId, follower.id);
  const comment = (body, extra = headers) => app.request("/api/posts/" + postId + "/comments", {
    method: "POST", headers: extra, body: JSON.stringify(body),
  });
  const postStatus = async () => (await db.query("SELECT status FROM posts WHERE id = ?").get(postId)).status;
  const commentCount = async () =>
    (await db.query("SELECT COUNT(*)::int AS n FROM comments WHERE post_id = ?").get(postId)).n;
  const notices = async () => {
    await Bun.sleep(400);
    return db.query("SELECT kind, path, excerpt FROM notifications WHERE user_id = ? ORDER BY id").all(follower.id);
  };
`;

run("staff can comment and move a post in one step, and followers get one notice", () =>
  withDatabase(
    staffSession +
      setup +
      `
    const res = await comment({ body: "<p>On the plan for next month.</p>", status: "planned" });
    assert.equal(res.status, 201, await res.clone().text());
    const added = await res.json();
    assert.equal(await postStatus(), "planned");
    assert.equal(await commentCount(), 1);
    const history = await db.query("SELECT status, actor_name FROM status_changes WHERE post_id = ? ORDER BY id").all(postId);
    assert.deepEqual(history.at(-1), { status: "planned", actor_name: "Staff" });
    assert.deepEqual(await notices(), [
      { kind: "status", path: "/post/" + postId + "#comment-" + added.id, excerpt: "Planned" },
    ]);

    const again = await comment({ body: "<p>Still planned.</p>", status: "planned" });
    assert.equal(again.status, 201);
    const second = await again.json();
    assert.equal(await postStatus(), "planned");
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM status_changes WHERE post_id = ? AND status = 'planned'").get(postId)).n, 1);
    const after = await notices();
    assert.equal(after.length, 2);
    assert.deepEqual(after[1], { kind: "comment", path: "/post/" + postId + "#comment-" + second.id, excerpt: "Still planned." });
  `,
  ),
);

run("only people who can change the status can move a post while commenting", () =>
  withDatabase(
    staffSession +
      setup +
      `
    const member = await createAccount("Mo Member", await memberRoleId());
    const refused = await comment({ body: "<p>Ship it</p>", status: "complete" }, member.headers);
    assert.equal(refused.status, 403);
    assert.equal((await refused.json()).error, "You need the Change post status permission.");

    await db.query("UPDATE workspace SET allow_guest_feedback = 1 WHERE id = 1").run();
    const guest = await comment({ body: "<p>Ship it</p>", name: "Gus", status: "complete" },
      { "Content-Type": "application/json" });
    assert.equal(guest.status, 403);

    const unknown = await comment({ body: "<p>Hmm</p>", status: "nowhere" });
    assert.equal(unknown.status, 400);
    assert.equal(await postStatus(), "open");
    assert.equal(await commentCount(), 0);

    const plain = await comment({ body: "<p>Thanks</p>" }, member.headers);
    assert.equal(plain.status, 201);
    assert.equal(await postStatus(), "open");

    const staffer = await createAccount("Sam Staff", await staffRoleId());
    const moved = await comment({ body: "<p>Working on it</p>", status: "in_progress" }, staffer.headers);
    assert.equal(moved.status, 201, await moved.clone().text());
    assert.equal(await postStatus(), "in_progress");
  `,
  ),
);

run("comments and moves on the same post at the same time all go through", () =>
  withDatabase(
    staffSession +
      setup +
      `
    const statuses = ["planned", "in_progress", "planned", "in_progress", "planned", "in_progress"];
    const results = await Promise.all(statuses.flatMap((status, i) => [
      comment({ body: "<p>Move " + i + "</p>", status }),
      comment({ body: "<p>Plain " + i + "</p>" }, follower.headers),
    ]));
    const codes = await Promise.all(results.map(async (res) => res.status + " " + (res.status === 201 ? "" : await res.text())));
    assert.deepEqual(codes.filter((code) => !code.startsWith("201")), []);
    assert.equal(await commentCount(), 12);
  `,
  ),
);

run("moving to Complete while commenting sends one notice that opens the comment, every time", () =>
  withDatabase(
    staffSession +
      setup +
      `
    const first = await (await comment({ body: "<p>Shipped in 2.1</p>", status: "complete" })).json();
    assert.deepEqual(await notices(), [
      { kind: "shipped", path: "/post/" + postId + "#comment-" + first.id, excerpt: "Complete" },
    ]);

    const back = await (await comment({ body: "<p>Reopened, found a bug</p>", status: "planned" })).json();
    const again = await (await comment({ body: "<p>Fixed in 2.2</p>", status: "complete" })).json();
    const all = await notices();
    assert.equal(all.length, 3);
    assert.deepEqual(all[1], { kind: "status", path: "/post/" + postId + "#comment-" + back.id, excerpt: "Planned" });
    assert.deepEqual(all[2], { kind: "comment", path: "/post/" + postId + "#comment-" + again.id, excerpt: "Fixed in 2.2" });
  `,
  ),
);

run(
  "someone who can change the status without the dashboard still notifies followers on a repeat Complete",
  () =>
    withDatabase(
      staffSession +
        setup +
        `
    const role = await db.query("INSERT INTO roles (name, permissions) VALUES ('Triage', ?) RETURNING id")
      .get(JSON.stringify(["change_post_status"]));
    const mover = await createAccount("Tia Triage", role.id);
    const first = await comment({ body: "<p>Shipped</p>", status: "complete" }, mover.headers);
    assert.equal(first.status, 201, await first.clone().text());
    await comment({ body: "<p>Reopened</p>", status: "planned" }, mover.headers);
    const again = await (await comment({ body: "<p>Shipped again</p>", status: "complete" }, mover.headers)).json();
    const all = await notices();
    assert.equal(all.length, 3);
    assert.deepEqual(all[2], { kind: "comment", path: "/post/" + postId + "#comment-" + again.id, excerpt: "Shipped again" });
  `,
    ),
);
