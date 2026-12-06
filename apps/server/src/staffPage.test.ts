import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";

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
