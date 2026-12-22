import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const helpers = `
  import { memberRoleId, staffRoleId, setUserRoles } from "./apps/server/src/roles";
  import { sessionKey } from "./apps/server/src/secret";
  const json = { "Content-Type": "application/json" };
  const now = () => Math.floor(Date.now() / 1000);
  const send = (path, h, method, body) =>
    app.request(path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const setExtra = (h, extraConfirmations) => send("/api/security", h, "PATCH", { extraConfirmations });
  const stale = () => db.exec("UPDATE sessions SET confirmed_at = 0");
  const fresh = () => db.query("UPDATE sessions SET confirmed_at = ?").run(now());
  const board = await db.query("SELECT id, slug FROM boards LIMIT 1").get();
  const addPost = async (title = "Dark mode") =>
    (await db.query("INSERT INTO posts (board_id,title,author_name) VALUES (?,?,'Callum') RETURNING id").get(board.id, title)).id;
  const addComment = async (postId) =>
    (await db.query("INSERT INTO comments (post_id,author_name,body) VALUES (?,'Callum','Please') RETURNING id").get(postId)).id;
  async function addPerson(name, { roleIds, passwordHash = "" } = {}) {
    const user = await db.query("INSERT INTO users (name,email,password_hash) VALUES (?,?,?) RETURNING id")
      .get(name, name.toLowerCase() + "@example.test", passwordHash);
    await setUserRoles(user.id, roleIds ?? [await memberRoleId()]);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id,user_id,expires_at,confirmed_at,created_at) VALUES (?,?,?,0,?)")
      .run(sessionKey(token), user.id, now() + 3600, now());
    return { id: user.id, headers: { ...json, Cookie: "sid=" + token } };
  }
  async function refused(res) {
    assert.equal(res.status, 403, await res.clone().text());
    const body = await res.json();
    assert.equal(body.code, "confirm_required");
    assert.equal(body.method, "password");
  }
  async function allowed(res) {
    assert.ok(res.status === 200 || res.status === 201, res.status + " " + (await res.clone().text()));
  }
  const exists = async (table, id) => Boolean(await db.query("SELECT 1 AS found FROM " + table + " WHERE id = ?").get(id));
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "only an owner who confirmed it's them can change extra confirmations, and only to known actions",
  () =>
    withDatabase(
      staffSession +
        helpers +
        `
    const state = await (await send("/api/security", headers, "GET")).json();
    assert.deepEqual(state.extraConfirmations, []);

    for (const bad of [["delete_board"], ["change_roles"], ["api_keys"], ["remove_staff"], "delete_post", [1], ["delete_post", "nope"]]) {
      const res = await send("/api/security", headers, "PATCH", { extraConfirmations: bad });
      assert.equal(res.status, 400, JSON.stringify(bad));
    }
    assert.deepEqual((await (await send("/api/security", headers, "GET")).json()).extraConfirmations, []);

    assert.equal((await setExtra(json, ["delete_post"])).status, 401);
    const member = await addPerson("Member", { passwordHash: await Bun.password.hash("member-pass") });
    assert.equal((await setExtra(member.headers, ["delete_post"])).status, 403);
    const staffer = await addPerson("Staffer", { roleIds: [await staffRoleId()], passwordHash: await Bun.password.hash("staff-pass") });
    await db.query("UPDATE sessions SET confirmed_at = ? WHERE user_id = ?").run(now(), staffer.id);
    const staffTry = await setExtra(staffer.headers, ["delete_post"]);
    assert.equal(staffTry.status, 403);
    assert.equal((await staffTry.json()).error, "Only an owner can change security settings.");

    await stale();
    await refused(await setExtra(headers, ["delete_post"]));
    assert.deepEqual((await (await send("/api/security", headers, "GET")).json()).extraConfirmations, []);
    assert.equal((await send("/api/auth/confirm", headers, "POST", { password: "wrong" })).status, 400);
    assert.equal((await send("/api/auth/confirm", headers, "POST", { password })).status, 200);
    const saved = await setExtra(headers, ["merge_posts", "delete_post", "delete_post"]);
    assert.equal(saved.status, 200);
    assert.deepEqual((await saved.json()).extraConfirmations, ["delete_post", "merge_posts"]);
    assert.equal((await db.query("SELECT extra_confirmations FROM workspace WHERE id = 1").get()).extra_confirmations, '["delete_post","merge_posts"]');
    const audit = await db.query("SELECT action, summary FROM audit_log ORDER BY id DESC LIMIT 1").get();
    assert.equal(audit.action, "settings.security");
    assert.match(audit.summary, /Extra confirmations: deleting a post, merging posts/);
    const backup = await (await send("/api/backup", headers, "GET")).json();
    assert.equal(backup.settings.extra_confirmations, '["delete_post","merge_posts"]');
    assert.equal(backup.settings.require_two_factor_staff, 0);

    await stale();
    await refused(await setExtra(headers, []));
    assert.deepEqual((await (await send("/api/security", headers, "GET")).json()).extraConfirmations, ["delete_post", "merge_posts"]);
    await fresh();
    assert.equal((await setExtra(headers, [])).status, 200);
    assert.match((await db.query("SELECT summary FROM audit_log ORDER BY id DESC LIMIT 1").get()).summary, /Extra confirmations: none/);

    await stale();
    assert.equal((await send("/api/security", headers, "PATCH", { ownerApproval: true })).status, 200);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "each extra action asks for a fresh confirmation only when an owner turned it on",
  () =>
    withDatabase(
      staffSession +
        helpers +
        `
    const all = ["delete_post", "delete_comment", "merge_posts", "suspend_user", "delete_user", "invite_staff", "edit_roles", "download_backup", "restore_backup", "maintenance"];
    const create = await send("/api/settings/api-keys", headers, "POST", { name: "Automation", permissions: ["dashboard", "delete_posts", "manage_posts"] });
    assert.equal(create.status, 201, await create.clone().text());
    const keyHeaders = { ...json, Authorization: "Bearer " + (await create.json()).key };
    assert.equal((await setExtra(headers, all)).status, 200);
    await db.exec("UPDATE workspace SET changelog_enabled = 1, changelog_comments = 1");
    const entry = await db.query("INSERT INTO changelog_entries (title,author_name) VALUES ('v1','Staff') RETURNING id").get();
    const addEntryComment = async () =>
      (await db.query("INSERT INTO changelog_comments (entry_id,author_name,body) VALUES (?,'Callum','Nice') RETURNING id").get(entry.id)).id;

    const actions = {
      delete_post: async () => {
        const id = await addPost();
        return { run: () => send("/api/posts/" + id, headers, "DELETE"), done: async () => !(await exists("posts", id)) };
      },
      delete_comment: async () => {
        const postId = await addPost();
        const id = await addComment(postId);
        return { run: () => send("/api/posts/" + postId + "/comments/" + id, headers, "DELETE"), done: async () => !(await exists("comments", id)) };
      },
      changelog_comment: async () => {
        const id = await addEntryComment();
        return { run: () => send("/api/changelog/" + entry.id + "/comments/" + id, headers, "DELETE"), done: async () => !(await exists("changelog_comments", id)) };
      },
      merge_posts: async () => {
        const source = await addPost("Source");
        const target = await addPost("Target");
        return { run: () => send("/api/posts/" + source + "/merge", headers, "POST", { targetId: target }), done: async () => !(await exists("posts", source)) };
      },
      suspend_user: async () => {
        const person = await addPerson("Sus" + crypto.randomUUID().slice(0, 6));
        return {
          run: () => send("/api/settings/users/" + person.id, headers, "PATCH", { suspended: true }),
          done: async () => (await db.query("SELECT suspended FROM users WHERE id = ?").get(person.id)).suspended === 1,
        };
      },
      delete_user: async () => {
        const person = await addPerson("Del" + crypto.randomUUID().slice(0, 6));
        return { run: () => send("/api/settings/users/" + person.id, headers, "DELETE"), done: async () => !(await exists("users", person.id)) };
      },
      report_delete_post: async () => {
        const id = await addPost();
        return { run: () => send("/api/reports/resolve", headers, "POST", { postId: id, action: "delete" }), done: async () => !(await exists("posts", id)) };
      },
      report_delete_comment: async () => {
        const postId = await addPost();
        const id = await addComment(postId);
        return { run: () => send("/api/reports/resolve", headers, "POST", { postId, commentId: id, action: "delete" }), done: async () => !(await exists("comments", id)) };
      },
      report_suspend: async () => {
        const person = await addPerson("Rep" + crypto.randomUUID().slice(0, 6));
        const postId = (await db.query("INSERT INTO posts (board_id,title,author_name,author_id) VALUES (?,'Spam','X',?) RETURNING id").get(board.id, person.id)).id;
        return {
          run: () => send("/api/reports/resolve", headers, "POST", { postId, action: "suspend" }),
          done: async () => (await db.query("SELECT suspended FROM users WHERE id = ?").get(person.id)).suspended === 1,
        };
      },
      create_role: async () => {
        const name = "Role " + crypto.randomUUID().slice(0, 6);
        return {
          run: () => send("/api/settings/roles", headers, "POST", { name }),
          done: async () => Boolean(await db.query("SELECT 1 AS found FROM roles WHERE name = ?").get(name)),
        };
      },
      update_role: async () => {
        const { id } = await db.query("INSERT INTO roles (name) VALUES (?) RETURNING id").get("Old " + crypto.randomUUID().slice(0, 6));
        return {
          run: () => send("/api/settings/roles/" + id, headers, "PATCH", { permissions: ["view_tasks"] }),
          done: async () => (await db.query("SELECT permissions FROM roles WHERE id = ?").get(id)).permissions.includes("view_tasks"),
        };
      },
      delete_role: async () => {
        const { id } = await db.query("INSERT INTO roles (name) VALUES (?) RETURNING id").get("Gone " + crypto.randomUUID().slice(0, 6));
        return { run: () => send("/api/settings/roles/" + id, headers, "DELETE"), done: async () => !(await exists("roles", id)) };
      },
      invite_staff: async () => {
        const email = crypto.randomUUID().slice(0, 8) + "@example.test";
        return {
          run: () => send("/api/settings/invites", headers, "POST", { email }),
          done: async () => Boolean(await db.query("SELECT 1 AS found FROM invites WHERE email = ?").get(email)),
        };
      },
      download_backup: async () => {
        const count = async () => (await db.query("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'backup.downloaded'").get()).n;
        const before = await count();
        return { run: () => send("/api/backup", headers, "GET"), done: async () => (await count()) > before };
      },
      maintenance: async () => {
        const enabled = !(await (await send("/api/maintenance", headers, "GET")).json()).enabled;
        return {
          run: () => send("/api/maintenance", headers, "PUT", { enabled, reason: "" }),
          done: async () => (await (await send("/api/maintenance", headers, "GET")).json()).enabled === enabled,
        };
      },
      wipe_board: async () => {
        const id = await addPost();
        return { run: () => send("/api/boards/" + board.slug + "/wipe", headers, "POST", { confirm: board.slug }), done: async () => !(await exists("posts", id)) };
      },
    };

    for (const [name, make] of Object.entries(actions)) {
      await stale();
      const action = await make();
      await refused(await action.run());
      assert.equal(await action.done(), false, name + " ran without a confirmation");
      await fresh();
      await allowed(await action.run());
      assert.equal(await action.done(), true, name + " did not run after a confirmation");
    }

    await stale();
    await refused(await send("/api/backup/download-check", headers, "POST"));
    await refused(await send("/api/backup/restore?replace=true", headers, "POST", {}));
    await fresh();
    await allowed(await send("/api/backup/download-check", headers, "POST"));
    assert.equal((await send("/api/backup/restore?replace=true", headers, "POST", {})).status, 400);
    await db.exec("UPDATE workspace SET maintenance_mode = 0");

    await db.query("UPDATE sessions SET confirmed_at = ?").run(now() - 9 * 60);
    const withinWindow = await actions.delete_post();
    await allowed(await withinWindow.run());
    await db.query("UPDATE sessions SET confirmed_at = ?").run(now() - 11 * 60);
    const pastWindow = await actions.delete_post();
    await refused(await pastWindow.run());

    await stale();
    const byKey = await addPost();
    await allowed(await send("/api/v1/posts/" + byKey, keyHeaders, "DELETE"));
    assert.equal(await exists("posts", byKey), false);
    const mergeSource = await addPost();
    const mergeTarget = await addPost();
    await allowed(await send("/api/v1/posts/" + mergeSource + "/merge", keyHeaders, "POST", { targetId: mergeTarget }));

    const passwordless = await addPerson("Ana", { roleIds: [await staffRoleId()] });
    await db.query("UPDATE roles SET permissions = ? WHERE id = ?").run(JSON.stringify(["dashboard", "delete_posts"]), await staffRoleId());
    const noCredential = await addPost();
    await allowed(await send("/api/posts/" + noCredential, passwordless.headers, "DELETE"));

    const member = await addPerson("Member", { passwordHash: await Bun.password.hash("member-pass") });
    const memberTarget = await addPost();
    const memberTry = await send("/api/posts/" + memberTarget, member.headers, "DELETE");
    assert.equal(memberTry.status, 403);
    assert.notEqual((await memberTry.json()).code, "confirm_required");
    assert.equal((await send("/api/posts/" + memberTarget, json, "DELETE")).status, 401);
    assert.equal(await exists("posts", memberTarget), true);

    await fresh();
    assert.equal((await setExtra(headers, [])).status, 200);
    for (const [name, make] of Object.entries(actions)) {
      await stale();
      const action = await make();
      await allowed(await action.run());
      assert.equal(await action.done(), true, name + " still asked after it was turned off");
    }

    const other = await addPerson("Other", { passwordHash: await Bun.password.hash("other-pass") });
    await refused(await send("/api/settings/users/" + other.id, headers, "PATCH", { roleIds: [await staffRoleId()] }));
    await refused(await send("/api/boards/" + board.slug, headers, "DELETE"));
    await refused(await send("/api/settings/api-keys", headers, "POST", { name: "Another" }));
  `,
    ),
);
