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
  import { ingest } from "./apps/server/src/inbound";
  import { createIntakePost } from "./apps/server/src/intake";
  await db.exec("DELETE FROM boards");
  const addBoard = async (slug, visibility = "public") =>
    (await db.query("INSERT INTO boards (slug,name,visibility) VALUES (?,?,?) RETURNING id").get(slug, slug, visibility)).id;
  const follow = (h, slug, following = true) =>
    send("/api/boards/" + slug + "/follow", h, "PUT", { following });
  const share = async (h, board, extra = {}) => {
    const res = await send("/api/posts", h, "POST", { board, title: "A long enough title", body: "", ...extra });
    assert.equal(res.status, 201, await res.clone().text());
    return (await res.json()).id;
  };
  const told = async (postId) => {
    await Bun.sleep(150);
    return (await db.query("SELECT user_id FROM notifications WHERE kind = 'post' AND path = ? ORDER BY user_id").all("/post/" + postId)).map((row) => row.user_id);
  };
`;

test.skipIf(!process.env.TEST_DATABASE_URL)("board followers hear about new suggestions once", () =>
  withDatabase(
    `${staffSession}${helpers}
    await addBoard("ideas");
    await addBoard("bugs");
    const [ana, ben] = [await person("Ana"), await person("Ben")];
    assert.equal((await follow(json, "ideas")).status, 401);
    assert.equal((await follow(ana.headers, "nope")).status, 404);
    for (const who of [ana, ana, ben]) assert.equal((await follow(who.headers, "ideas")).status, 200);

    const boards = await (await send("/api/boards", ana.headers)).json();
    assert.deepEqual(boards.map((board) => [board.slug, board.following]), [["ideas", true], ["bugs", false]]);
    assert.ok((await (await send("/api/boards")).json()).every((board) => board.following === false));

    assert.deepEqual(await told(await share(ana.headers, "ideas")), [ben.id]);
    assert.deepEqual(await told(await share(headers, "bugs")), []);
    const inbox = await (await send("/api/notifications", ben.headers)).json();
    assert.equal(inbox.items[0].kind, "post");
    assert.equal(inbox.items[0].actorName, "Ana");
    assert.equal(inbox.items[0].excerpt, "ideas");

    assert.equal((await follow(ben.headers, "ideas", false)).status, 200);
    assert.deepEqual(await told(await share(headers, "ideas")), [ana.id]);
    await db.query("UPDATE users SET suspended = 1 WHERE id = ?").run(ana.id);
    assert.deepEqual(await told(await share(headers, "ideas")), []);
  `,
  ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "private boards and posts never reach followers without access",
  () =>
    withDatabase(
      `${staffSession}${helpers}
    const secret = await addBoard("secret", "roles");
    await addBoard("ideas");
    const role = await db.query("INSERT INTO roles (name,permissions) VALUES ('Beta','[]') RETURNING id").get();
    await db.query("INSERT INTO board_view_roles (board_id,role_id) VALUES (?,?)").run(secret, role.id);
    const [beta, member] = [await person("Beta"), await person("Member")];
    await db.query("INSERT INTO user_roles (user_id,role_id) VALUES (?,?)").run(beta.id, role.id);

    assert.equal((await follow(member.headers, "secret")).status, 404);
    assert.equal((await follow(beta.headers, "secret")).status, 200);
    assert.deepEqual(await told(await share(headers, "secret")), [beta.id]);
    await db.query("DELETE FROM user_roles WHERE user_id = ? AND role_id = ?").run(beta.id, role.id);
    assert.deepEqual(await told(await share(headers, "secret")), []);

    assert.equal((await follow(member.headers, "ideas")).status, 200);
    assert.deepEqual(await told(await share(headers, "ideas", { visibility: "staff" })), []);
    assert.deepEqual(await told(await share(headers, "ideas")), [member.id]);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "emailed suggestions reach board followers and imports don't",
  () =>
    withDatabase(
      `${staffSession}${helpers}
    const ideas = await addBoard("ideas");
    const [ana, ben] = [await person("Ana"), await person("Ben")];
    await db.query("UPDATE users SET email = 'ben@example.test' WHERE id = ?").run(ben.id);
    for (const who of [ana, ben]) await follow(who.headers, "ideas");
    const mail = await ingest({ from: "Ben <ben@example.test>", to: [], subject: "Emailed idea", text: "Please add this" });
    assert.equal(mail.ok, true, mail.message);
    const emailed = await db.query("SELECT id FROM posts WHERE title = 'Emailed idea'").get();
    assert.deepEqual(await told(emailed.id), [ana.id]);
    const imported = await createIntakePost({
      boardId: ideas, title: "Imported idea", body: "", authorName: "Sam", authorId: null, voterId: "import:1",
    });
    assert.deepEqual(await told(imported), []);
  `,
    ),
);
