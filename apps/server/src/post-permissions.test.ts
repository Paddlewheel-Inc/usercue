import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "status changes and deletion are separate permissions",
  () =>
    withDatabase(
      staffSession +
        `
    import { setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    const account = async (permissions) => {
      const role = await db.query("INSERT INTO roles (name,permissions) VALUES (?,?) RETURNING id")
        .get("Role " + crypto.randomUUID(), JSON.stringify(permissions));
      const user = await db.query("INSERT INTO users (name) VALUES (?) RETURNING id").get("Person");
      await setUserRoles(user.id, [role.id]);
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
        .run(sessionKey(token), user.id, Math.floor(Date.now()/1000) + 3600);
      return { Cookie: "sid=" + token, "Content-Type": "application/json" };
    };
    const created = await app.request("/api/posts", {
      method: "POST", headers, body: JSON.stringify({ title: "A post", body: "", board: "feature-requests" })
    });
    assert.equal(created.status, 201);
    const post = await created.json();
    const status = await account(["dashboard", "change_post_status"]);
    const patch = (h, body) => app.request("/api/posts/" + post.id, { method: "PATCH", headers: h, body: JSON.stringify(body) });
    assert.equal((await patch(status, { status: "planned" })).status, 200);
    assert.equal((await patch(status, { title: "Renamed" })).status, 403);
    assert.equal((await app.request("/api/posts/" + post.id, { method: "DELETE", headers: status })).status, 403);
    const editor = await account(["dashboard", "manage_posts"]);
    assert.equal((await patch(editor, { title: "Renamed" })).status, 200);
    assert.equal((await patch(editor, { status: "open" })).status, 403);
    const remover = await account(["dashboard", "delete_posts"]);
    assert.equal((await app.request("/api/posts/" + post.id, { method: "DELETE", headers: remover })).status, 200);
    const owner = await db.query("SELECT permissions FROM roles WHERE key = 'owner'").get();
    assert.ok(JSON.parse(owner.permissions).includes("delete_posts"));
    const staff = await db.query("SELECT permissions FROM roles WHERE key = 'staff'").get();
    assert.ok(JSON.parse(staff.permissions).includes("change_post_status"));
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "roles that could manage posts keep status and delete after upgrade",
  () =>
    withDatabase(`
    await db.exec("DELETE FROM schema_marks WHERE key = 'split_post_permissions'");
    const role = await db.query("INSERT INTO roles (name,permissions) VALUES (?,?) RETURNING id")
      .get("Legacy", JSON.stringify(["dashboard","manage_posts"]));
    const other = await db.query("INSERT INTO roles (name,permissions) VALUES (?,?) RETURNING id")
      .get("Viewer", JSON.stringify(["dashboard"]));
    await initDb();
    await initDb();
    const legacy = JSON.parse((await db.query("SELECT permissions FROM roles WHERE id = ?").get(role.id)).permissions);
    assert.deepEqual(legacy.sort(), ["change_post_status","dashboard","delete_posts","manage_posts"]);
    const viewer = JSON.parse((await db.query("SELECT permissions FROM roles WHERE id = ?").get(other.id)).permissions);
    assert.deepEqual(viewer, ["dashboard"]);
  `),
);
