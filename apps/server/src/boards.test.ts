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
  const names = async (h = {}) => (await (await send("/api/boards", h)).json()).map((board) => board.name);
  const reorder = (h, ids) => send("/api/boards/order", h, "PUT", { ids });
`;

test.skipIf(!process.env.TEST_DATABASE_URL)("boards keep the order staff give them", () =>
  withDatabase(
    `${staffSession}${helpers}
    await db.exec("DELETE FROM boards");
    const ids = {};
    for (const name of ["Ideas", "Bugs", "Order"]) {
      const res = await send("/api/boards", headers, "POST", { name });
      assert.equal(res.status, 201);
      ids[name] = (await res.json()).id;
    }
    assert.deepEqual(await names(), ["Ideas", "Bugs", "Order"]);

    assert.equal((await reorder(headers, [ids.Order, ids.Ideas, ids.Bugs])).status, 200);
    assert.deepEqual(await names(), ["Order", "Ideas", "Bugs"]);
    assert.equal((await send("/api/boards", headers, "POST", { name: "Later" })).status, 201);
    assert.deepEqual(await names(), ["Order", "Ideas", "Bugs", "Later"]);

    for (const bad of [[ids.Order], [ids.Order, ids.Order, ids.Ideas, ids.Bugs], [ids.Order, ids.Ideas, ids.Bugs, 9999]]) {
      assert.equal((await reorder(headers, bad)).status, 400);
    }
    assert.equal((await send("/api/boards/order", headers, "PATCH", { name: "Orders" })).status, 200);
    assert.deepEqual(await names(), ["Orders", "Ideas", "Bugs", "Later"]);

    const all = Object.values(ids);
    assert.equal((await reorder(json, all)).status, 401);
    assert.equal((await reorder((await person("Member")).headers, all)).status, 403);
    assert.equal((await reorder((await person("Triage", ["dashboard", "manage_posts"])).headers, all)).status, 403);
  `,
  ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "reordering leaves boards someone can't see where they were",
  () =>
    withDatabase(
      `${staffSession}${helpers}
    await db.exec("DELETE FROM boards");
    const add = async (slug, visibility, position) => (await db.query(
      "INSERT INTO boards (slug,name,visibility,position) VALUES (?,?,?,?) RETURNING id",
    ).get(slug, slug, visibility, position)).id;
    const first = await add("first", "public", 0);
    const secret = await add("secret", "roles", 1);
    const last = await add("last", "public", 2);
    const keeper = await person("Keeper", ["manage_boards"]);

    assert.deepEqual(await names(keeper.headers), ["first", "last"]);
    const missing = await reorder(keeper.headers, [first, secret, last]);
    assert.equal(missing.status, 400);
    assert.ok(!(await missing.text()).includes("secret"));
    assert.equal((await reorder(keeper.headers, [last, first])).status, 200);
    assert.deepEqual(await names(headers), ["last", "secret", "first"]);
  `,
    ),
);
