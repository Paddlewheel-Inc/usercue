import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const helpers = `
  import { memberRoleId, setUserRoles } from "./apps/server/src/roles";
  import { sessionKey } from "./apps/server/src/secret";
  const send = (path, method = "GET", body, h = headers) =>
    app.request("/api" + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  async function member() {
    const user = await db.query("INSERT INTO users (name,email) VALUES ('Member','member@example.test') RETURNING id").get();
    await setUserRoles(user.id, [await memberRoleId()]);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,4102444800)").run(sessionKey(token), user.id);
    return { "Content-Type": "application/json", Cookie: "sid=" + token };
  }
  const addTag = async (name) =>
    (await (await send("/tags", "POST", { name, color: "pink" })).json()).id;
  const read = async (path) => {
    const res = await send(path);
    assert.equal(res.status, 200);
    return res.json();
  };
`;

test.skipIf(!process.env.TEST_DATABASE_URL)("tasks take tags and can be filtered by them", () =>
  withDatabase(
    `${staffSession}${helpers}
    const [design, api] = [await addTag("Design"), await addTag("API")];
    const created = await send("/tasks", "POST", { title: "Logo", tagIds: [design, api, api] });
    assert.equal(created.status, 201);
    const task = await created.json();
    assert.deepEqual(task.tags.map((tag) => tag.name), ["API", "Design"]);
    await send("/tasks", "POST", { title: "Untagged" });

    assert.deepEqual((await read("/tasks?tag=" + design)).map((item) => item.title), ["Logo"]);
    assert.equal((await read("/tasks/counts?tag=" + design)).total, 1);
    assert.equal((await read("/tasks")).length, 2);

    assert.equal((await send("/tasks/" + task.id, "PATCH", { priority: "high" })).status, 200);
    assert.equal((await read("/tasks/" + task.id)).tags.length, 2);
    const cut = await (await send("/tasks/" + task.id, "PATCH", { tagIds: [api] })).json();
    assert.deepEqual(cut.tags.map((tag) => tag.id), [api]);

    assert.equal((await send("/tasks/" + task.id, "PATCH", { tagIds: [9999] })).status, 400);
    assert.equal((await send("/tasks", "POST", { title: "Bad", tagIds: [9999] })).status, 400);
    assert.equal((await send("/tags/" + api, "DELETE")).status, 200);
    assert.deepEqual((await read("/tasks/" + task.id)).tags, []);

    assert.equal((await send("/tasks/" + task.id, "PATCH", { tagIds: [design] }, await member())).status, 403);
  `,
  ),
);
