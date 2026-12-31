import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const helpers = `
  import { matchAutomod } from "./apps/server/src/automod";
  import { ingest } from "./apps/server/src/inbound";
  import { memberRoleId, setUserRoles } from "./apps/server/src/roles";
  import { sessionKey } from "./apps/server/src/secret";
  globalThis.fetch = async () => Response.json({});
  const guest = { "Content-Type": "application/json" };
  const board = await db.query("SELECT slug FROM boards LIMIT 1").get();
  const call = (path, method = "GET", body, as = headers) =>
    app.request("http://localhost/api" + path, { method, headers: as, body: body && JSON.stringify(body) });
  const user = (await db.query("INSERT INTO users (name,email) VALUES ('Member','member@example.test') RETURNING id").get()).id;
  await setUserRoles(user, [await memberRoleId()]);
  const token = crypto.randomUUID();
  await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,4102444800)").run(sessionKey(token), user);
  const member = { Cookie: "sid=" + token, "Content-Type": "application/json" };
  const post = (title, as = member, extra = {}) => call("/posts", "POST", { board: board.slug, title, ...extra }, as);
  const add = (json) => call("/automod/rules", "POST", json);
  const slowPattern = "(.+).*\\\\1.*\\\\1!";
  const slowText = Array.from({ length: 400 }, (_, i) =>
    String.fromCharCode(97 + (((i + 1) ** 2 * 7 + (i + 1) ** 3) % 26))).join("") + "#!";
  const reports = () => db.query("SELECT post_id, comment_id, reporter_name FROM reports ORDER BY id").all();
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "automod blocks or reports what guests and members write",
  () =>
    withDatabase(`
    ${staffSession}
    ${helpers}
    assert.equal((await post("A spamword here")).status, 201);
    assert.equal((await add({ pattern: "/\\\\bspamword\\\\b/i" })).status, 201);
    assert.equal((await add({ pattern: "dodgy\\\\.example", action: "report" })).status, 201);
    assert.equal((await add({ pattern: "onlycomments", appliesTo: "comments" })).status, 201);

    const blocked = await post("A SpamWord here");
    assert.equal(blocked.status, 400);
    assert.match((await blocked.json()).error, /doesn't allow/);
    assert.equal((await post("Spam\\u200bword")).status, 400);
    assert.equal((await post("Title", member, { body: "<p>spamword</p>" })).status, 400);
    assert.equal((await post("Title", guest, { name: "spamword" })).status, 400);
    assert.equal((await post("notspamwords")).status, 201);
    assert.equal((await post("onlycomments")).status, 201);
    assert.equal((await post("spamword from staff", headers)).status, 201);

    const { id } = await (await post("Fine")).json();
    const comment = (body, as = member) => call("/posts/" + id + "/comments", "POST", { body, name: "Guest" }, as);
    assert.equal((await comment("<p>spamword</p>")).status, 400);
    assert.equal((await comment("<p>spamword</p>", guest)).status, 400);
    assert.equal((await comment("<p>onlycomments</p>")).status, 400);
    const good = await (await comment("<p>Good idea</p>")).json();
    assert.equal((await call("/posts/" + id + "/comments/" + good.id, "PATCH", { body: "<p>spamword</p>" }, member)).status, 400);
    assert.equal((await call("/posts/" + id, "PATCH", { title: "spamword" }, member)).status, 400);
    assert.deepEqual(await reports(), []);

    const flagged = await comment('<p><a href="https://dodgy.example/x">Look</a></p>');
    assert.equal(flagged.status, 201);
    assert.deepEqual(await reports(), [{ post_id: id, comment_id: (await flagged.json()).id, reporter_name: "Automod" }]);

    await db.exec("UPDATE workspace SET changelog_enabled = 1, changelog_comments = 1");
    const entry = (await db.query("INSERT INTO changelog_entries (title,author_name,published_at) VALUES ('v1','Staff',1) RETURNING id").get()).id;
    assert.equal((await call("/changelog/" + entry + "/comments", "POST", { body: "<p>spamword</p>" }, member)).status, 400);
    assert.equal((await call("/changelog/" + entry + "/comments", "POST", { body: "<p>Nice</p>" }, member)).status, 201);
    const reportOnly = await call("/changelog/" + entry + "/comments", "POST", { body: '<p><a href="https://dodgy.example/x">Look</a></p>' }, member);
    assert.equal(reportOnly.status, 201);

    const mail = await ingest({ from: "Ana <ana@example.test>", to: [], subject: "spamword", text: "Hi" });
    assert.equal(mail.ok, false);
    assert.match(mail.message, /blocked by automod/);
  `),
  60000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "automod rules need manage_settings, refuse bad patterns and survive slow ones",
  () =>
    withDatabase(`
    ${staffSession}
    ${helpers}
    for (const as of [guest, member]) {
      const denied = as === guest ? 401 : 403;
      assert.equal((await call("/automod", "GET", undefined, as)).status, denied);
      assert.equal((await call("/automod", "PATCH", { defaults: true }, as)).status, denied);
      assert.equal((await call("/automod/rules", "POST", { pattern: "x" }, as)).status, denied);
      assert.equal((await call("/automod/rules/1", "DELETE", undefined, as)).status, denied);
    }
    for (const pattern of ["(", "[a", "a{2,1}", ".*", "x*", "a|", "y".repeat(201)]) {
      assert.equal((await add({ pattern })).status, 400, pattern);
    }

    assert.equal((await post("What the f\\u0075ck")).status, 201);
    assert.equal((await (await call("/automod", "PATCH", { defaults: true })).json()).defaults, true);
    assert.equal((await post("What the f\\u0075ck")).status, 400);
    for (const title of ["Scunthorpe classic mode", "Assign a class", "Shitake recipes", "Cocktail list", "Raccoon icon"]) {
      assert.equal((await post(title)).status, 201, title);
    }

    const { rules } = await (await add({ pattern: slowPattern })).json();
    const started = performance.now();
    assert.equal(await matchAutomod("posts", [slowText]), null);
    const took = performance.now() - started;
    assert.ok(took > 400 && took < 3000, String(took));
    const off = await (await call("/automod/rules/" + rules[0].id, "PATCH", { enabled: false })).json();
    assert.equal(off.rules[0].enabled, false);
        const backup = await (await call("/backup")).json();
    assert.equal(backup.tables.automod_rules[0].pattern, slowPattern);
    assert.equal(backup.settings.automod_defaults, 1);
    assert.equal((await (await call("/automod/rules/" + rules[0].id, "DELETE")).json()).rules.length, 0);
  `),
  60000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a slow automod pattern doesn't stop the others from being checked",
  () =>
    withDatabase(`
    ${staffSession}
    ${helpers}
    await call("/automod", "PATCH", { defaults: true });
    assert.equal((await add({ pattern: slowPattern })).status, 201);
    assert.equal((await add({ pattern: "dodgy", action: "report" })).status, 201);
    assert.equal((await add({ pattern: "spamword" })).status, 201);
    const started = performance.now();
    assert.equal((await matchAutomod("posts", ["dodgy spamword " + slowText]))?.pattern, "spamword");
    assert.equal((await matchAutomod("posts", ["dodgy " + slowText]))?.action, "report");
    assert.equal((await matchAutomod("posts", ["wanker " + slowText]))?.action, "block");
    assert.equal(await matchAutomod("posts", ["fine " + slowText]), null);
    assert.ok(performance.now() - started < 12000);
  `),
  60000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "automod refuses patterns that match most messages",
  () =>
    withDatabase(`
    ${staffSession}
    ${helpers}
    for (const pattern of [".", "e", "\\\\w", "\\\\s", "[a-z]+", "^", "the|a", "(?!x)."]) {
      const refused = await add({ pattern });
      assert.equal(refused.status, 400, pattern);
      assert.match((await refused.json()).error, /most messages/, pattern);
    }
    for (const pattern of ["\\\\bcasino\\\\b", "https?://", "\\\\d{6,}", "[^\\\\x01-\\\\x7f]", "please", "^.{1,3}$", "(.)\\\\1{5,}"]) {
      const accepted = await add({ pattern });
      assert.equal(accepted.status, 201, pattern + " " + (await accepted.clone().text()));
    }

    const { id } = await db.query("INSERT INTO automod_rules (pattern, applies_to, action) VALUES ('.', 'all', 'block') RETURNING id").get();
    assert.equal((await post("Fine")).status, 400);
    assert.equal((await call("/automod/rules/" + id, "PATCH", { enabled: false })).status, 200);
    assert.equal((await post("Fine")).status, 201);
    assert.equal((await call("/automod/rules/" + id, "PATCH", { pattern: "e" })).status, 400);
  `),
  60000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "skip automod decides which roles and API keys are checked",
  () =>
    withDatabase(`
    ${staffSession}
    ${helpers}
    const { hashSecret } = await import("./apps/server/src/secret");
    const { ownerRoleId, staffRoleId } = await import("./apps/server/src/roles");
    const perms = async (table, id) =>
      JSON.parse((await db.query("SELECT permissions FROM " + table + " WHERE id = ?").get(id)).permissions);
    const role = async (name, permissions) =>
      (await db.query("INSERT INTO roles (name, permissions) VALUES (?, ?) RETURNING id").get(name, JSON.stringify(permissions))).id;
    const owner = (await db.query("SELECT user_id FROM user_roles WHERE role_id = ?").get(await ownerRoleId())).user_id;
    const key = async (secret, permissions) =>
      (await db.query("INSERT INTO api_keys (user_id, name, key_hash, prefix, permissions) VALUES (?, 'Key', ?, 'uc_', ?) RETURNING id")
        .get(owner, hashSecret(secret), JSON.stringify(permissions))).id;

    assert.ok((await perms("roles", await ownerRoleId())).includes("skip_automod"));
    assert.ok((await perms("roles", await staffRoleId())).includes("skip_automod"));
    assert.ok(!(await perms("roles", await memberRoleId())).includes("skip_automod"));

    const helper = await role("Helper", ["dashboard"]);
    const staffKey = await key("uc_staffkeystaffkey", ["dashboard"]);
    const plainKey = await key("uc_plainkeyplainkey", []);
    await db.exec("DELETE FROM schema_marks WHERE key = 'skip_automod_permission'");
    await initDb();
    assert.deepEqual(await perms("roles", helper), ["dashboard", "skip_automod"]);
    assert.deepEqual(await perms("api_keys", staffKey), ["dashboard", "skip_automod"]);
    assert.deepEqual(await perms("api_keys", plainKey), []);

    assert.equal((await add({ pattern: "spamword" })).status, 201);
    const viaKey = async (secret) =>
      (await app.request("http://localhost/api/v1/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + secret },
        body: JSON.stringify({ board: board.slug, title: "A spamword here" }),
      })).status;
    assert.equal(await viaKey("uc_staffkeystaffkey"), 201);
    assert.equal(await viaKey("uc_plainkeyplainkey"), 400);

    await setUserRoles(user, [await role("Checked staff", ["dashboard"])]);
    assert.equal((await post("A spamword here")).status, 400);
    await setUserRoles(user, [await role("Trusted", ["skip_automod"])]);
    assert.equal((await post("A spamword here")).status, 201);
  `),
  60000,
);
