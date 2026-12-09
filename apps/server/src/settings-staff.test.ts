import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "settings list only people whose roles open the dashboard, oldest first",
  () =>
    withDatabase(
      staffSession +
        `
    const { memberRoleId, setUserRoles, staffRoleId } = await import("./apps/server/src/roles");
    const helper = await db.query("INSERT INTO roles (name, permissions) VALUES ('Helper', '[\\"dashboard\\"]') RETURNING id").get();
    const people = {};
    for (const [index, name] of ["Agent", "Member", "Mixed", "Nobody"].entries()) {
      people[name] = (await db.query(
        "INSERT INTO users (name, email, avatar_url, created_at) VALUES (?, ?, ?, ?) RETURNING id",
      ).get(name, name.toLowerCase() + "@example.test", name === "Agent" ? "/a.png" : "", 4102444800 + index)).id;
    }
    await setUserRoles(people.Agent, [await staffRoleId()]);
    await setUserRoles(people.Member, [await memberRoleId()]);
    await setUserRoles(people.Mixed, [await memberRoleId(), helper.id]);
    await db.query("DELETE FROM user_roles WHERE user_id = ?").run(people.Nobody);

    const response = await app.request("/api/settings", { headers });
    assert.equal(response.status, 200);
    const { staff } = await response.json();
    assert.deepEqual(staff.map((person) => person.name), ["Staff", "Agent", "Mixed"]);
    const agent = staff[1];
    assert.deepEqual(Object.keys(agent).sort(), ["avatarUrl", "createdAt", "email", "id", "name", "roleName", "roles"]);
    assert.equal(agent.id, people.Agent);
    assert.equal(agent.email, "agent@example.test");
    assert.equal(agent.avatarUrl, "/a.png");
    assert.equal(agent.createdAt, 4102444800);
    assert.equal(agent.roleName, "Staff");
    assert.deepEqual(agent.roles.map((role) => role.name), ["Staff"]);
    assert.equal(staff[2].avatarUrl, null);
    assert.deepEqual(staff[2].roles.map((role) => role.name).sort(), ["Helper", "Member"]);
  `,
    ),
);
