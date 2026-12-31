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
  await db.exec("DELETE FROM boards");
  const addBoard = async (slug, visibility = "public") =>
    (await db.query("INSERT INTO boards (slug,name,visibility) VALUES (?,?,?) RETURNING id").get(slug, slug, visibility)).id;
  const [ideas, bugs] = [await addBoard("ideas"), await addBoard("bugs")];
  const addTag = async (name, boardIds) => {
    const res = await send("/api/tags", headers, "POST", { name, color: "pink", boardIds });
    assert.equal(res.status, 201, await res.clone().text());
    return (await res.json()).id;
  };
  const tagsFor = async (h = {}) => (await (await send("/api/tags", h)).json());
  const share = (h, board, tagIds, title = "A long enough title") =>
    send("/api/posts", h, "POST", { board, title, body: "", tagIds });
  const patch = (id, body, h = headers) => send("/api/posts/" + id, h, "PATCH", body);
  const tagsOf = async (id) =>
    (await (await send("/api/posts/" + id, headers)).json()).tags.map((tag) => tag.id).sort((a, b) => a - b);
`;

test.skipIf(!process.env.TEST_DATABASE_URL)("tags only go on the boards they belong to", () =>
  withDatabase(
    `${staffSession}${helpers}
    assert.equal((await send("/api/settings", headers, "PATCH", { customerTags: true })).status, 200);
    const everywhere = await addTag("Any");
    const crash = await addTag("Crash", [bugs]);
    assert.deepEqual((await tagsFor()).map((tag) => [tag.id, tag.boardIds]), [[everywhere, []], [crash, [bugs]]]);

    const refused = await share(headers, "ideas", [everywhere, crash]);
    assert.equal(refused.status, 400);
    assert.equal((await refused.json()).error, "That tag isn't used on this board.");
    assert.equal((await share(headers, "ideas", [999])).status, 400);
    const created = await share(headers, "bugs", [everywhere, crash]);
    assert.equal(created.status, 201);
    const id = (await created.json()).id;

    assert.equal((await patch(id, { board: "ideas" })).status, 200);
    assert.deepEqual(await tagsOf(id), [everywhere, crash]);
    assert.equal((await patch(id, { tagIds: [crash] })).status, 200);
    assert.equal((await patch(id, { tagIds: [everywhere] })).status, 200);
    assert.equal((await patch(id, { tagIds: [everywhere, crash] })).status, 400);
    assert.equal((await patch(id, { board: "bugs", tagIds: [crash] })).status, 200);
    assert.equal((await patch(id, { board: "ideas", tagIds: [everywhere] })).status, 200);
    assert.deepEqual(await tagsOf(id), [everywhere]);

    const bad = await send("/api/tags/" + crash, headers, "PATCH", { boardIds: [999] });
    assert.equal(bad.status, 400);
    const member = await person("Member");
    assert.equal((await send("/api/tags/" + crash, member.headers, "PATCH", { boardIds: [] })).status, 403);
    const renamed = await (await send("/api/tags/" + crash, headers, "PATCH", { name: "Crashes" })).json();
    assert.deepEqual(renamed.boardIds, [bugs]);

    const kept = await send("/api/boards/bugs", headers, "DELETE");
    assert.equal(kept.status, 400);
    assert.match((await kept.json()).error, /Crashes/);
    assert.equal((await send("/api/tags/" + crash, headers, "PATCH", { boardIds: [] })).status, 200);
    assert.equal((await send("/api/boards/bugs", headers, "DELETE")).status, 200);
  `,
  ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "required tags are skipped where a board has none, and hidden boards stay hidden",
  () =>
    withDatabase(
      `${staffSession}${helpers}
    const secret = await addBoard("secret", "roles");
    const crash = await addTag("Crash", [bugs, secret]);
    const internal = await addTag("Internal", [secret]);
    await send("/api/settings", headers, "PATCH", { customerTags: true, customerTagsRequired: true });
    const member = await person("Member");

    assert.equal((await share(member.headers, "ideas", [])).status, 201);
    const missing = await share(member.headers, "bugs", []);
    assert.equal(missing.status, 400);
    assert.equal((await missing.json()).error, "Choose a tag.");

    for (const h of [{}, member.headers]) {
      assert.deepEqual((await tagsFor(h)).map((tag) => [tag.id, tag.boardIds]), [[crash, [bugs]]]);
    }
    assert.equal((await tagsFor(headers)).length, 2);

    const helper = await person("Helper", ["manage_posts"]);
    const edit = (boardIds) => send("/api/tags/" + crash, helper.headers, "PATCH", { boardIds });
    assert.equal((await edit([secret])).status, 400);
    assert.deepEqual((await (await edit([ideas])).json()).boardIds, [ideas]);
    assert.deepEqual((await tagsFor(headers)).find((tag) => tag.id === crash).boardIds, [ideas, secret]);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "merging carries over only the tags that were chosen",
  () =>
    withDatabase(
      `${staffSession}${helpers}
    const crash = await addTag("Crash", [bugs]);
    const design = await addTag("Design", [ideas]);
    const make = async (board, tagIds) => {
      const row = await db.query("INSERT INTO posts (board_id,title,author_name) VALUES (?,'Post','Callum') RETURNING id").get(board);
      for (const tag of tagIds) await db.query("INSERT INTO post_tags (post_id,tag_id) VALUES (?,?)").run(row.id, tag);
      return row.id;
    };
    const merge = (id, targetId, tagIds) => send("/api/posts/" + id + "/merge", headers, "POST", { targetId, tagIds });
    const target = await make(ideas, []);

    const source = await make(bugs, [crash]);
    const other = await addTag("Slow", [bugs]);
    assert.equal((await merge(source, target, [other])).status, 400);
    assert.equal((await merge(source, target, [design])).status, 200);
    assert.deepEqual(await tagsOf(target), [design]);
    assert.equal((await merge(await make(bugs, [other]), target, [])).status, 200);
    assert.deepEqual(await tagsOf(target), [design]);
    assert.equal((await merge(await make(bugs, [crash]), target)).status, 200);
    assert.deepEqual(await tagsOf(target), [crash, design]);
  `,
    ),
);
