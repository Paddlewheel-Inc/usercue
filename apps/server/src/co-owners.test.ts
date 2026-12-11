import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const accounts = `
    import { ownerRoleId, staffRoleId, setUserRoles } from "./apps/server/src/roles";
    import { sessionKey } from "./apps/server/src/secret";
    const primary = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    const createAccount = async (name, role) => {
      const user = await db.query("INSERT INTO users (name) VALUES (?) RETURNING id").get(name);
      await setUserRoles(user.id, [role]);
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
        .run(sessionKey(token), user.id, Math.floor(Date.now()/1000) + 3600);
      return {id:user.id, headers: { Cookie: "sid=" + token, "Content-Type":"application/json" }};
    };
    const setCoOwner = (id, h, coOwner) => app.request("/api/security/co-owners/" + id, {
      method: "PUT", headers: h, body: JSON.stringify({ coOwner })
    });
    const patch = (id, h, body) => app.request("/api/settings/users/" + id, {
      method: "PATCH", headers: h, body: JSON.stringify(body)
    });
    const coOwnerIn = async (h) => {
      const users = (await (await app.request("/api/settings/users", { headers: h })).json()).users;
      return Object.fromEntries(users.map((u) => [u.id, u.coOwner]));
    };
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "only the primary owner chooses co-owners, and other owners cannot change them",
  () =>
    withDatabase(
      staffSession +
        accounts +
        `
    const second = await createAccount("Second owner", await ownerRoleId());
    const third = await createAccount("Third owner", await ownerRoleId());
    const staffer = await createAccount("Staffer", await staffRoleId());

    const guest = await app.request("/api/security/co-owners/" + second.id, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ coOwner: true })
    });
    assert.equal(guest.status, 401);
    assert.equal((await setCoOwner(second.id, third.headers, true)).status, 403);
    assert.equal((await setCoOwner(second.id, staffer.headers, true)).status, 403);
    assert.equal((await setCoOwner(staffer.id, headers, true)).status, 400);
    assert.equal((await setCoOwner(primary.id, headers, true)).status, 400);

    const made = await setCoOwner(second.id, headers, true);
    assert.equal(made.status, 200);
    const info = await made.json();
    assert.deepEqual(
      info.owners.map((o) => [o.id, o.coOwner]),
      [[primary.id, false], [second.id, true], [third.id, false]],
    );
    assert.equal((await coOwnerIn(headers))[second.id], true);
    const audit = await db.query("SELECT summary FROM audit_log WHERE action = 'user.co_owner'").all();
    assert.equal(audit.length, 1);

    const demote = await patch(second.id, third.headers, { roleIds: [await staffRoleId()] });
    assert.equal(demote.status, 403);
    assert.equal((await demote.json()).error, "Only the primary owner can change a co-owner's account.");
    assert.equal((await patch(second.id, third.headers, { suspended: true })).status, 403);
    for (const path of ["users", "staff"]) {
      const res = await app.request("/api/settings/" + path + "/" + second.id, { method: "DELETE", headers: third.headers });
      assert.equal(res.status, 403);
    }
    const bio = await app.request("/api/settings/users/" + second.id + "/bio", { method: "DELETE", headers: third.headers });
    assert.equal(bio.status, 403);
    await db.query("UPDATE users SET email = 'second@example.test' WHERE id = ?").run(second.id);
    const reset = await app.request("/api/security/users/" + second.id + "/reset-link", {
      method: "POST", headers: third.headers
    });
    assert.equal(reset.status, 403);
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas')");
    const board = await db.query("SELECT id FROM boards WHERE slug = 'ideas'").get();
    const post = await db.query("INSERT INTO posts (board_id, title, author_name, author_id) VALUES (?, ?, ?, ?) RETURNING id")
      .get(board.id, "Idea", "Second owner", second.id);
    const reported = await app.request("/api/reports/resolve", {
      method: "POST", headers: third.headers, body: JSON.stringify({ postId: post.id, action: "suspend" })
    });
    assert.equal(reported.status, 403);
    assert.equal((await setCoOwner(second.id, third.headers, false)).status, 403);
    assert.equal((await setCoOwner(third.id, second.headers, true)).status, 403);

    const fourth = await createAccount("Fourth owner", await ownerRoleId());
    assert.equal((await patch(fourth.id, second.headers, { suspended: true })).status, 200);

    assert.equal((await patch(second.id, headers, { roleIds: [await staffRoleId()] })).status, 200);
    assert.equal((await coOwnerIn(headers))[second.id], false);
    assert.equal((await patch(second.id, headers, { roleIds: [await ownerRoleId()] })).status, 200);
    assert.equal((await coOwnerIn(headers))[second.id], false);
    assert.equal((await patch(second.id, third.headers, { suspended: true })).status, 200);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the primary owner can remove a co-owner, who is then an ordinary owner again",
  () =>
    withDatabase(
      staffSession +
        accounts +
        `
    const second = await createAccount("Second owner", await ownerRoleId());
    const third = await createAccount("Third owner", await ownerRoleId());
    assert.equal((await setCoOwner(second.id, headers, true)).status, 200);
    assert.equal((await patch(second.id, third.headers, { suspended: true })).status, 403);
    const removed = await setCoOwner(second.id, headers, false);
    assert.equal(removed.status, 200);
    assert.equal((await removed.json()).owners.find((o) => o.id === second.id).coOwner, false);
    assert.equal((await patch(second.id, third.headers, { suspended: true })).status, 200);
    assert.equal((await setCoOwner(second.id, headers, true)).status, 400);
    const again = await setCoOwner(second.id, headers, false);
    assert.equal(again.status, 400);
    assert.equal((await again.json()).error, "This person isn't a co-owner.");

    assert.equal((await setCoOwner(third.id, headers, true)).status, 200);
    assert.equal((await patch(third.id, headers, { suspended: true })).status, 200);
    assert.equal((await setCoOwner(third.id, headers, false)).status, 200);
    assert.equal((await coOwnerIn(headers))[third.id], false);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the flag only counts while someone holds the Owner role, and a new primary owner drops it",
  () =>
    withDatabase(
      staffSession +
        accounts +
        `
    const second = await createAccount("Second owner", await ownerRoleId());
    const third = await createAccount("Third owner", await ownerRoleId());
    const leftover = await createAccount("Staffer", await staffRoleId());
    await db.query("UPDATE users SET co_owner = 1 WHERE id = ?").run(leftover.id);
    assert.equal((await patch(leftover.id, third.headers, { roleIds: [await ownerRoleId()] })).status, 200);
    assert.equal((await coOwnerIn(headers))[leftover.id], false);

    assert.equal((await setCoOwner(second.id, headers, true)).status, 200);
    const handover = await app.request("/api/security/primary-owner", {
      method: "POST", headers, body: JSON.stringify({ userId: second.id })
    });
    assert.equal(handover.status, 200);
    assert.equal((await coOwnerIn(headers))[second.id], false);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a suspended co-owner stays on the owner list so the primary owner can remove them",
  () =>
    withDatabase(
      staffSession +
        accounts +
        `
    import { listOwners } from "./apps/server/src/primary-owner";
    const second = await createAccount("Second owner", await ownerRoleId());
    const third = await createAccount("Third owner", await ownerRoleId());
    assert.equal((await setCoOwner(second.id, headers, true)).status, 200);
    assert.equal((await patch(second.id, headers, { suspended: true })).status, 200);
    assert.equal((await patch(third.id, headers, { suspended: true })).status, 200);

    const owners = async () => (await (await app.request("/api/security", { headers })).json()).owners;
    assert.deepEqual(
      (await owners()).map((o) => [o.id, o.coOwner, o.suspended]),
      [[primary.id, false, false], [second.id, true, true], [third.id, false, true]],
    );
    assert.deepEqual((await listOwners()).map((o) => o.id), [primary.id]);
    assert.equal((await setCoOwner(third.id, headers, true)).status, 400);
    const handover = await app.request("/api/security/primary-owner", {
      method: "POST", headers, body: JSON.stringify({ userId: second.id })
    });
    assert.equal(handover.status, 400);

    assert.equal((await setCoOwner(second.id, headers, false)).status, 200);
    assert.deepEqual(
      (await owners()).map((o) => [o.id, o.coOwner]),
      [[primary.id, false], [second.id, false], [third.id, false]],
    );
  `,
    ),
);
