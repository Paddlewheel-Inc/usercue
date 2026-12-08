import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a Discord bot syncs mapped server roles onto linked accounts",
  () =>
    withDatabase(`
    ${staffSession}
    import { memberRoleId, userRoleIds } from "./apps/server/src/roles";
    import { syncAllDiscordMembers, syncDiscordMember } from "./apps/server/src/discordRoles";
    const guild = "123456789012345678";
    const SUPPORTER = "300000000000000001";
    const MOD = "300000000000000002";
    const members = { "111111111111111111": [SUPPORTER], "222222222222222222": [SUPPORTER, MOD] };
    let status = 200;
    const seen = [];
    globalThis.fetch = async (url, init) => {
      const path = new URL(String(url)).pathname;
      seen.push({ path, auth: init.headers.Authorization });
      if (status !== 200) return new Response("{}", { status });
      if (path.endsWith("/roles")) {
        return Response.json([
          { id: guild, name: "@everyone", color: 0, position: 0, managed: false },
          { id: SUPPORTER, name: "Supporter", color: 0xff8800, position: 2, managed: false },
          { id: MOD, name: "Moderator", color: 0, position: 3, managed: false },
          { id: "300000000000000003", name: "Bot", color: 0, position: 4, managed: true, tags: { bot_id: "1" } },
          { id: "300000000000000004", name: "Server Booster", color: 0, position: 1, managed: true, tags: { premium_subscriber: null } },
        ]);
      }
      const id = path.split("/").pop();
      return id in members ? Response.json({ roles: members[id] }) : Response.json({ code: 10007 }, { status: 404 });
    };
    const call = async (method, path, body) => {
      const res = await app.request("/api/discord-roles" + path, { method, headers, body: body && JSON.stringify(body) });
      return { status: res.status, json: await res.json() };
    };
    const role = (name, permissions) =>
      db.query("INSERT INTO roles (name, permissions) VALUES (?, ?) RETURNING id").get(name, JSON.stringify(permissions));
    const supporter = await role("Supporters", []);
    const moderator = await role("Mods", ["dashboard", "delete_posts"]);
    const owner = (await db.query("SELECT id FROM roles WHERE key = 'owner'").get()).id;
    const member = await memberRoleId();
    const person = async (name, subject) => {
      const user = await db.query("INSERT INTO users (name, email, role_id) VALUES (?, ?, ?) RETURNING id").get(name, name + "@example.test", member);
      await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(user.id, member);
      if (subject) await db.query("INSERT INTO oauth_accounts (provider, subject, user_id) VALUES ('discord', ?, ?)").run(subject, user.id);
      return user.id;
    };
    const alice = await person("alice", "111111111111111111");
    const bob = await person("bob", "222222222222222222");
    const gone = await person("gone", "999999999999999999");
    const carl = await person("carl", null);
    const roles = async (id) => (await userRoleIds(id)).sort((a, b) => a - b);

    assert.equal((await call("PUT", "", { enabled: true })).status, 400);
    assert.equal((await call("PUT", "", { guildId: "nope" })).status, 400);
    const saved = await call("PUT", "", { botToken: "bot-token-for-the-test-123456", guildId: guild, enabled: true });
    assert.equal(saved.status, 200);
    assert.deepEqual([saved.json.tokenSet, saved.json.enabled, saved.json.linkedPeople], [true, true, 3]);
    assert.ok(!JSON.stringify(saved.json).includes("bot-token-for-the-test"));

    const listed = await call("GET", "/guild");
    assert.deepEqual(listed.json.roles.map((r) => r.name), ["Moderator", "Supporter", "Server Booster"]);
    assert.equal(listed.json.roles[1].color, "#ff8800");
    assert.equal(seen[0].auth, "Bot bot-token-for-the-test-123456");

    assert.equal((await call("PUT", "/links", { links: [{ discordRoleId: MOD, discordName: "Moderator", roleId: owner }] })).status, 400);
    const linked = await call("PUT", "/links", { links: [
      { discordRoleId: SUPPORTER, discordName: "Supporter", roleId: supporter.id },
      { discordRoleId: MOD, discordName: "Moderator", roleId: moderator.id },
    ] });
    assert.equal(linked.json.links.length, 2);

    // An admin can keep links someone else made, but can't link a role with more than they hold.
    const { sessionKey } = await import("./apps/server/src/secret");
    const admins = await role("Admins", ["dashboard", "manage_settings", "manage_roles"]);
    const admin = (await db.query("INSERT INTO users (name, email, role_id) VALUES ('Admin', 'admin@example.test', ?) RETURNING id").get(admins.id)).id;
    await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(admin, admins.id);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), admin, 4102444800);
    const asAdmin = async (links) => (await app.request("/api/discord-roles/links", {
      method: "PUT",
      headers: { Cookie: "sid=" + token, "Content-Type": "application/json" },
      body: JSON.stringify({ links }),
    })).status;
    const kept = [
      { discordRoleId: SUPPORTER, discordName: "Supporter", roleId: supporter.id },
      { discordRoleId: MOD, discordName: "Moderator", roleId: moderator.id },
    ];
    assert.equal(await asAdmin(kept), 200);
    assert.equal(await asAdmin([kept[0], { ...kept[1], roleId: admins.id }]), 200);
    assert.equal(await asAdmin([{ ...kept[0], roleId: moderator.id }, { ...kept[1], roleId: admins.id }]), 403);
    assert.equal(await asAdmin(kept), 403);
    assert.equal((await call("PUT", "/links", { links: kept })).status, 200);

    await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(gone, supporter.id);
    const synced = await call("POST", "/sync");
    assert.equal(synced.status, 200);
    assert.deepEqual([synced.json.lastSync.ok, synced.json.lastSync.checked, synced.json.lastSync.updated], [true, 3, 3]);
    assert.deepEqual(await roles(alice), [member, supporter.id].sort((a, b) => a - b));
    assert.deepEqual(await roles(bob), [member, supporter.id, moderator.id].sort((a, b) => a - b));
    assert.deepEqual(await roles(gone), [member]);
    assert.deepEqual(await roles(carl), [member]);

    members["111111111111111111"] = [];
    assert.equal(await syncDiscordMember(alice), true);
    assert.deepEqual(await roles(alice), [member]);
    assert.equal(await syncDiscordMember(alice), false);
    assert.equal(await syncDiscordMember(carl), false);

    status = 401;
    const failed = await call("POST", "/sync");
    assert.equal(failed.json.lastSync.ok, false);
    assert.match(failed.json.lastSync.message, /bot token/);
    assert.equal((await call("GET", "/guild")).status, 502);
    assert.deepEqual(await roles(bob), [member, supporter.id, moderator.id].sort((a, b) => a - b));

    status = 404;
    const lost = await syncAllDiscordMembers(async () => {});
    assert.equal(lost.ok, false);
    assert.match(lost.message, /couldn't find that server/);
    assert.deepEqual(await roles(bob), [member, supporter.id, moderator.id].sort((a, b) => a - b));

    status = 200;
    const moved = await call("PUT", "", { guildId: "876543210987654321" });
    assert.equal(moved.json.links.length, 0);
  `),
  30000,
);
