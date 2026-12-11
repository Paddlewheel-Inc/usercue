import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";
import { staffSession, withDatabase } from "../test/database";

const databaseUrl = process.env.TEST_DATABASE_URL;

const script = `
const { db, initDb } = await import("./apps/server/src/db.ts");
const { app } = await import("./apps/server/src/app.ts");
const { hashSecret } = await import("./apps/server/src/secret.ts");
const { ownerRoleId } = await import("./apps/server/src/roles.ts");
await initDb();
const addUser = db.query("INSERT INTO users (name, email, role_id) VALUES (?, ?, ?) RETURNING id");
const owner = await addUser.get("Owner", "owner@example.test", await ownerRoleId());
const other = await addUser.get("Other", "other@example.test", await ownerRoleId());
const addRole = db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING");
for (const user of [owner, other]) await addRole.run(user.id, await ownerRoleId());
const addKey = db.query("INSERT INTO api_keys (user_id, name, key_hash, prefix, permissions) VALUES (?, 'Test', ?, 'uc_', ?)");
await addKey.run(owner.id, hashSecret("uc_editor"), '["dashboard","manage_staff_page"]');
await addKey.run(owner.id, hashSecret("uc_team"), '["dashboard"]');
await addKey.run(owner.id, hashSecret("uc_none"), '[]');
const call = (key, method, path, body) =>
  app.request("/api/v1/staff-page" + path, {
    method,
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
const anonymous = (await app.request("/api/v1/staff-page")).status;
const hidden = (await call("uc_none", "GET", "")).status;
const refused = (await call("uc_team", "PUT", "/settings", { enabled: true })).status;
const own = await (await call("uc_editor", "POST", "/entries", { userId: owner.id })).json();
const both = await (await call("uc_editor", "POST", "/entries", { userId: other.id })).json();
const mine = own.entries[0].id;
const theirs = both.entries.find((entry) => entry.userId === other.id).id;
const ownBio = (await call("uc_team", "PATCH", "/entries/" + mine + "/bio", { bio: "<p>Hi</p><script>x</script>" })).status;
const theirBio = (await call("uc_team", "PATCH", "/entries/" + theirs + "/bio", { bio: "<p>No</p>" })).status;
const noScope = (await call("uc_none", "PATCH", "/entries/" + mine + "/bio", { bio: "" })).status;
await call("uc_editor", "PUT", "/settings", { enabled: true });
const page = await (await call("uc_none", "GET", "")).json();
const bio = page.entries.find((entry) => entry.id === mine).bio;
console.log(JSON.stringify({ anonymous, hidden, refused, ownBio, theirBio, noScope, bio }));
process.exit(0);
`;

test.skipIf(!databaseUrl)("limits staff page API keys to their permissions", async () => {
  const admin = new SQL(databaseUrl!);
  const schema = `staff_${randomUUID().replaceAll("-", "")}`;
  await admin.unsafe(`CREATE SCHEMA ${schema}`);
  try {
    const url = new URL(databaseUrl!);
    url.searchParams.set("options", `-csearch_path=${schema}`);
    const child = Bun.spawn([process.execPath, "-e", script], {
      cwd: fileURLToPath(new URL("../../..", import.meta.url)),
      env: { ...process.env, DATABASE_URL: url.toString() },
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = await new Response(child.stdout).text();
    const error = await new Response(child.stderr).text();
    if ((await child.exited) !== 0) throw new Error(`Staff page failed: ${error}`);
    expect(JSON.parse(output)).toEqual({
      anonymous: 401,
      hidden: 404,
      refused: 403,
      ownBio: 200,
      theirBio: 403,
      noScope: 403,
      bio: "<p>Hi</p>",
    });
  } finally {
    await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});

test.skipIf(!databaseUrl)(
  "only unsuspended people with a dashboard role count as staff for assignment and the staff page",
  () =>
    withDatabase(`
    ${staffSession}
    import { listAssignableStaff } from "./apps/server/src/workspace";
    import { memberRoleId, staffRoleId } from "./apps/server/src/roles";
    const role = db.query("INSERT INTO roles (name, permissions) VALUES (?, ?) RETURNING id");
    const helper = (await role.get("Helper", '["dashboard"]')).id;
    const editor = (await role.get("Editor", '["manage_posts"]')).id;
    const lookalike = (await role.get("Lookalike", JSON.stringify(["dashboards", 'x"dashboard"']))).id;
    const empty = (await role.get("Empty", "[]")).id;
    const person = db.query("INSERT INTO users (name, email, suspended) VALUES (?, ?, ?) RETURNING id");
    const grant = db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)");
    const people = {};
    for (const [name, roles, suspended] of [
      ["Helper", [helper], 0],
      ["Built-in staff", [await staffRoleId()], 0],
      ["Editor and helper", [editor, helper], 0],
      ["Editor", [editor], 0],
      ["Member", [await memberRoleId()], 0],
      ["Lookalike", [lookalike, empty], 0],
      ["No roles", [], 0],
      ["Suspended helper", [helper], 1],
    ]) {
      const { id } = await person.get(name, name.replaceAll(" ", ".") + "@example.test", suspended);
      for (const roleId of roles) await grant.run(id, roleId);
      people[name] = id;
      await db.query("INSERT INTO staff_page_entries (user_id) VALUES (?)").run(id);
    }
    const owner = (await db.query("SELECT id FROM users WHERE name = 'Staff'").get()).id;

    const expected = ["Staff", "Helper", "Built-in staff", "Editor and helper"];
    assert.deepEqual((await listAssignableStaff()).map((row) => row.name), expected);
    assert.equal((await listAssignableStaff())[0].id, owner);

    const manage = await (await app.request("/api/staff-page/manage", { headers })).json();
    assert.deepEqual(
      manage.members.map((row) => row.name),
      ["Built-in staff", "Editor and helper", "Helper", "Staff"],
    );
    assert.deepEqual(
      Object.fromEntries(manage.entries.map((row) => [row.name, row.hidden])),
      {
        Helper: null,
        "Built-in staff": null,
        "Editor and helper": null,
        Editor: "No team access",
        Member: "No team access",
        Lookalike: "No team access",
        "No roles": "No team access",
        "Suspended helper": "Suspended",
      },
    );
  `),
);
