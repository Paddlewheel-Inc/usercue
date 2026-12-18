import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const adminHelpers = `
  import { runAdmin } from "./apps/server/src/admin";
  import { sessionKey } from "./apps/server/src/secret";
  import { memberRoleId, setUserRoles } from "./apps/server/src/roles";
  const json = { "Content-Type": "application/json" };
  const admin = async (args, secrets = []) => {
    const out = [];
    const err = [];
    const code = await runAdmin(args, {
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      secret: async () => secrets.shift() ?? "",
    });
    return { code, out: out.join("\\n"), err: err.join("\\n") };
  };
  const signIn = (email, password) => app.request("/api/auth/login", {
    method: "POST", headers: json, body: JSON.stringify({ email, password })
  });
  const addSession = async (userId) => {
    await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)")
      .run(sessionKey(crypto.randomUUID()), userId, Math.floor(Date.now()/1000) + 3600);
  };
  const sessionCount = async (userId) =>
    (await db.query("SELECT COUNT(*)::int AS n FROM sessions WHERE user_id = ?").get(userId)).n;
  const audit = async () =>
    (await db.query("SELECT actor_id, actor_name, action, summary FROM audit_log ORDER BY id").all());
  const owner = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
  const member = await db.query("INSERT INTO users (name,email,password_hash) VALUES ('Member','member@example.test',?) RETURNING id")
    .get(await Bun.password.hash("member-password"));
  await setUserRoles(member.id, [await memberRoleId()]);
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the admin command lists people and resets passwords from the server",
  () =>
    withDatabase(
      staffSession +
        adminHelpers +
        `
    const list = await admin(["users"]);
    assert.equal(list.code, 0);
    assert.match(list.out, /#\\d+  Staff <staff@example.test>  \\(Owner/);
    assert.match(list.out, /Member <member@example.test>/);
    assert.doesNotMatch((await admin(["users", "member"])).out, /Staff/);

    assert.equal((await admin(["reset-password", "nobody@example.test"])).code, 1);
    assert.equal((await admin(["reset-password"])).code, 1);
    assert.equal((await admin(["reset-password", "staff@example.test", "--force"])).code, 64);

    await db.query("UPDATE workspace SET staff_reset_needs_owner = 1 WHERE id = 1").run();
    const link = await admin(["reset-password", "STAFF@example.test"]);
    assert.equal(link.code, 0, link.err);
    const token = link.out.match(/\\/reset-password\\/(\\S+)/)[1];
    const reset = await app.request("/api/auth/password/reset/" + token, {
      method: "POST", headers: json, body: JSON.stringify({ password: "console-reset-password" })
    });
    assert.equal(reset.status, 200);
    assert.equal((await signIn("staff@example.test", "console-reset-password")).status, 200);

    await addSession(member.id);
    const short = await admin(["reset-password", String(member.id), "--set"], ["short", "short"]);
    assert.equal(short.code, 1);
    const mismatch = await admin(["reset-password", String(member.id), "--set"], ["new-password-1", "new-password-2"]);
    assert.equal(mismatch.code, 1);
    assert.equal((await signIn("member@example.test", "member-password")).status, 200);
    const set = await admin(["reset-password", "#" + member.id, "--set"], ["typed-password", "typed-password"]);
    assert.equal(set.code, 0, set.err);
    assert.equal(await sessionCount(member.id), 0);
    assert.notEqual((await signIn("member@example.test", "member-password")).status, 200);
    assert.equal((await signIn("member@example.test", "typed-password")).status, 200);

    const entries = await audit();
    const fromConsole = entries.filter((entry) => entry.actor_name === "Server console");
    assert.deepEqual(fromConsole.map((entry) => [entry.actor_id, entry.action, entry.summary]), [
      [null, "user.reset_link", "Created a password reset link for Staff"],
      [null, "user.updated", "Set a new password for Member"],
    ]);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the admin command turns off two-factor, signs out, makes owners and suspends",
  () =>
    withDatabase(
      staffSession +
        adminHelpers +
        `
    await db.query("UPDATE users SET totp_enabled = 1, totp_secret_cipher = 'x' WHERE id = ?").run(owner.id);
    await db.query("INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, 'h')").run(owner.id);
    await db.query("INSERT INTO passkeys (user_id, credential_id, public_key, counter, transports, name) VALUES (?, 'cred', 'key', 0, '', 'Phone')")
      .run(owner.id);
    assert.match((await admin(["users", "staff"])).out, /two-factor on, 1 passkey/);
    const off = await admin(["2fa", "off", "staff@example.test"]);
    assert.equal(off.code, 0, off.err);
    const after = await db.query("SELECT totp_enabled FROM users WHERE id = ?").get(owner.id);
    assert.equal(after.totp_enabled, 0);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM recovery_codes WHERE user_id = ?").get(owner.id)).n, 0);
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM passkeys WHERE user_id = ?").get(owner.id)).n, 0);
    assert.match((await admin(["2fa", "off", "staff@example.test"])).out, /Nothing to do/);

    await addSession(member.id);
    await addSession(member.id);
    const ended = await admin(["sessions", "end", "member@example.test"]);
    assert.match(ended.out, /out of 2 sessions/);
    assert.equal(await sessionCount(member.id), 0);

    const lastOwner = await admin(["suspend", "staff@example.test"]);
    assert.equal(lastOwner.code, 1);
    assert.match(lastOwner.err, /only active owner/);

    const promoted = await admin(["owner", "add", "member@example.test"]);
    assert.equal(promoted.code, 0, promoted.err);
    const memberMe = await signIn("member@example.test", "member-password");
    const memberCookie = memberMe.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    const me = await (await app.request("/api/auth/me", { headers: { Cookie: memberCookie } })).json();
    assert.ok(me.user.permissions.includes("dashboard"));
    assert.ok(me.user.roles.some((role) => role.name === "Owner"));
    assert.ok(!me.user.roles.some((role) => role.name === "Member"));
    assert.match((await admin(["owner", "add", "member@example.test"])).out, /already an owner/);

    const suspended = await admin(["suspend", "staff@example.test"]);
    assert.equal(suspended.code, 0, suspended.err);
    assert.equal((await (await app.request("/api/auth/me", { headers })).json()).user, null);
    assert.equal((await admin(["reset-password", "staff@example.test"])).code, 1);
    assert.equal((await admin(["unsuspend", "staff@example.test"])).code, 0);
    assert.equal((await db.query("SELECT suspended FROM users WHERE id = ?").get(owner.id)).suspended, 0);

    assert.equal((await admin(["2fa", "on", "staff@example.test"])).code, 64);
    assert.equal((await admin(["help"])).code, 0);

    const actions = (await audit()).filter((entry) => entry.actor_name === "Server console").map((entry) => entry.summary);
    assert.deepEqual(actions, [
      "Turned off two-factor for Staff",
      "Signed Member out everywhere",
      "Made Member an owner",
      "Updated Staff: suspended",
      "Updated Staff: unsuspended",
    ]);
  `,
    ),
);
