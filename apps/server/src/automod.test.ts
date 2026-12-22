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
  const reports = () => db.query("SELECT post_id, comment_id, reporter_name FROM reports ORDER BY id").all();
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "automod blocks or reports what guests and members write, and skips staff",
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

    const { rules } = await (await add({ pattern: "(a+)+$" })).json();
    const started = performance.now();
    await matchAutomod("posts", ["a".repeat(20000) + "!"]);
    assert.ok(performance.now() - started < 3000);
    const off = await (await call("/automod/rules/" + rules[0].id, "PATCH", { enabled: false })).json();
    assert.equal(off.rules[0].enabled, false);
    assert.equal(await matchAutomod("posts", ["aaa"]), null);
    const backup = await (await call("/backup")).json();
    assert.equal(backup.tables.automod_rules[0].pattern, "(a+)+$");
    assert.equal(backup.settings.automod_defaults, 1);
    assert.equal((await (await call("/automod/rules/" + rules[0].id, "DELETE")).json()).rules.length, 0);
  `),
  60000,
);
