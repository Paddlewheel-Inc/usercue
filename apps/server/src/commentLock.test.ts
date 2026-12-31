import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const helpers = `
  import { memberRoleId, setUserRoles } from "./apps/server/src/roles";
  import { sessionKey } from "./apps/server/src/secret";
  const json = { "Content-Type": "application/json" };
  const send = (path, h, method = "GET", body) =>
    app.request(path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const now = Math.floor(Date.now() / 1000);
  async function person(name, permissions) {
    const user = await db.query("INSERT INTO users (name,email,password_hash) VALUES (?,?,'') RETURNING id")
      .get(name, name.toLowerCase() + "@example.test");
    let role = await memberRoleId();
    if (permissions) {
      role = (await db.query("INSERT INTO roles (name,permissions) VALUES (?,?) RETURNING id")
        .get(name, JSON.stringify(permissions))).id;
    }
    await setUserRoles(user.id, [role]);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at,confirmed_at,created_at) VALUES (?,?,?,0,?)")
      .run(sessionKey(token), user.id, now + 3600, now);
    return { id: user.id, headers: { ...json, Cookie: "sid=" + token } };
  }
  const board = await db.query("SELECT id, slug FROM boards LIMIT 1").get();
  const addPost = async (title) =>
    (await db.query("INSERT INTO posts (board_id,title,author_name) VALUES (?,?,'Callum') RETURNING id").get(board.id, title)).id;
  const comment = (h, id, extra = {}) =>
    send("/api/posts/" + id + "/comments", h, "POST", { body: "<p>Hello</p>", ...extra });
  const post = async (id, h = {}) => (await send("/api/posts/" + id, h)).json();
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "locked comments are refused to everyone but editors",
  () =>
    withDatabase(
      `${staffSession}${helpers}
    const id = await addPost("Dark mode");
    const member = await person("Member");
    const triage = await person("Triage", ["dashboard", "change_post_status"]);
    const lock = (h, locked) => send("/api/posts/" + id + "/lock", h, "POST", { locked });

    assert.equal((await lock(json, true)).status, 401);
    assert.equal((await lock(member.headers, true)).status, 403);
    assert.equal((await lock(triage.headers, true)).status, 403);
    assert.equal((await comment(member.headers, id)).status, 201);

    assert.equal((await lock(headers, true)).status, 200);
    assert.equal((await post(id)).commentLock, "staff");
    for (const h of [json, member.headers, triage.headers]) {
      const res = await comment(h, id, h === json ? { name: "Guest" } : {});
      assert.equal(res.status, 403);
      assert.equal((await res.json()).error, "Comments on this suggestion are locked.");
    }
    assert.equal((await comment(headers, id)).status, 201);
    assert.equal((await send("/api/posts/" + id + "/vote", member.headers, "POST", {})).status, 200);

    const makeKey = async (permissions) => {
      const res = await send("/api/settings/api-keys", headers, "POST", { name: "Key", permissions });
      return { ...json, Authorization: "Bearer " + (await res.json()).key };
    };
    const path = "/api/v1/posts/" + id + "/comments";
    assert.equal((await send(path, await makeKey([]), "POST", { body: "<p>Hi</p>" })).status, 403);
    assert.equal((await send(path, await makeKey(["manage_posts"]), "POST", { body: "<p>Hi</p>" })).status, 201);

    assert.equal((await lock(headers, false)).status, 200);
    assert.equal((await comment(member.headers, id)).status, 201);
    assert.equal((await send("/api/posts/999/lock", headers, "POST", { locked: true })).status, 404);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "closed suggestions lock only while the setting is on",
  () =>
    withDatabase(
      `${staffSession}${helpers}
    const closed = await addPost("Old idea");
    const done = await addPost("Shipped");
    const member = await person("Member");
    const move = (id, status) => send("/api/posts/" + id, headers, "PATCH", { status });
    await move(closed, "closed");
    await move(done, "complete");
    assert.equal((await comment(member.headers, closed)).status, 201);

    const setting = (h) => send("/api/community/settings", h, "PATCH", { lockClosedComments: true });
    assert.equal((await setting(member.headers)).status, 403);
    assert.equal((await (await setting(headers)).json()).lockClosedComments, true);
    assert.equal((await post(closed)).commentLock, "closed");
    assert.equal((await comment(member.headers, closed)).status, 403);
    assert.equal((await comment(headers, closed)).status, 201);
    assert.equal((await comment(member.headers, done)).status, 201);
    const triage = await person("Triage", ["dashboard", "change_post_status"]);
    assert.equal((await comment(triage.headers, closed)).status, 403);
    assert.equal((await comment(member.headers, closed, { status: "open" })).status, 403);
    assert.equal((await comment(triage.headers, closed, { status: "closed" })).status, 403);
    assert.equal((await comment(triage.headers, closed, { status: "open" })).status, 201);
    assert.equal((await post(closed)).commentLock, null);
    await move(closed, "closed");
    await send("/api/posts/" + closed + "/lock", headers, "POST", { locked: true });
    assert.equal((await comment(triage.headers, closed, { status: "open" })).status, 403);
    await send("/api/posts/" + closed + "/lock", headers, "POST", { locked: false });

    await move(closed, "open");
    assert.equal((await post(closed)).commentLock, null);
    assert.equal((await comment(member.headers, closed)).status, 201);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)("one comment can be pinned on each suggestion", () =>
  withDatabase(
    `${staffSession}${helpers}
    import { mergePosts } from "./apps/server/src/merge";
    const [id, other] = [await addPost("Dark mode"), await addPost("Night theme")];
    const member = await person("Member");
    const add = async (postId) => (await (await comment(headers, postId)).json()).id;
    const [first, second, elsewhere] = [await add(id), await add(id), await add(other)];
    const pin = (h, postId, commentId, pinned = true) =>
      send("/api/posts/" + postId + "/comments/" + commentId + "/pin", h, "POST", { pinned });
    const pins = async (postId) =>
      (await post(postId)).comments.filter((item) => item.pinned).map((item) => item.id);

    assert.equal((await pin(json, id, first)).status, 401);
    assert.equal((await pin(member.headers, id, first)).status, 403);
    assert.equal((await pin(headers, id, elsewhere)).status, 404);
    assert.deepEqual(await pins(id), []);

    assert.equal((await pin(headers, id, first)).status, 200);
    assert.equal((await pin(headers, id, second)).status, 200);
    assert.deepEqual(await pins(id), [second]);
    assert.equal((await pin(headers, id, second, false)).status, 200);
    assert.deepEqual(await pins(id), []);

    await pin(headers, id, first);
    await pin(headers, other, elsewhere);
    assert.equal(await mergePosts(other, id), true);
    assert.deepEqual(await pins(id), [first]);

    const source = await addPost("Low light");
    const kept = await add(source);
    await pin(headers, source, kept);
    await pin(headers, id, first, false);
    assert.equal(await mergePosts(source, id), true);
    assert.deepEqual(await pins(id), [kept]);
  `,
  ),
);
