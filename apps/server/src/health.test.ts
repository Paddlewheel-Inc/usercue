import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the health page needs manage_settings and works with an API key",
  () =>
    withDatabase(
      staffSession +
        `
    assert.equal((await app.request("/api/settings/health")).status, 401);
    const key = async (permissions) => {
      const res = await app.request("/api/settings/api-keys", { method: "POST", headers,
        body: JSON.stringify({ name: permissions.join(" "), permissions, expiry: "never" }) });
      assert.equal(res.status, 201, await res.clone().text());
      return { Authorization: "Bearer " + (await res.json()).key };
    };
    const viewer = await key(["dashboard"]);
    assert.equal((await app.request("/api/v1/settings/health", { headers: viewer })).status, 403);
    const admin = await key(["dashboard", "manage_settings"]);
    const res = await app.request("/api/v1/settings/health", { headers: admin });
    assert.equal(res.status, 200);
    const { checks } = await res.json();
    const byId = Object.fromEntries(checks.map((check) => [check.id, check]));
    assert.equal(byId.key.status, "ok");
    assert.equal(byId["email-out"].status, "off");
    assert.equal(byId.webhooks.status, "off");
    assert.equal((await app.request("/api/settings/health", { headers })).status, 200);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a secret saved with another key shows as a problem without revealing any secret",
  () =>
    withDatabase(
      staffSession +
        `
    import { randomBytes } from "node:crypto";
    import { encryptSecret, encryptWith } from "./apps/server/src/secret";
    const lost = encryptWith(randomBytes(32), "lost google secret");
    await db.query("INSERT INTO oauth_providers (provider, client_id, secret_cipher, secret_hash, enabled) VALUES (?, ?, ?, ?, 1)")
      .run("google", "client", lost, "hash");
    const smtp = encryptSecret("smtp password");
    await db.query("UPDATE workspace SET smtp_enabled = 1, smtp_host = 'smtp.example.test', smtp_from = 'team@example.test', smtp_user = 'team', smtp_pass_cipher = ? WHERE id = 1")
      .run(smtp);
    const created = await app.request("/api/integrations/webhooks", { method: "POST", headers,
      body: JSON.stringify({ name: "Zapier", url: "https://hooks.example.test/private-path", events: ["post.created"] }) });
    assert.equal(created.status, 201, await created.clone().text());
    const res = await app.request("/api/settings/health", { headers });
    assert.equal(res.status, 200);
    const text = await res.text();
    for (const hidden of ["lost google secret", lost, "smtp password", smtp, "private-path"]) {
      assert.ok(!text.includes(hidden), hidden);
    }
    const byId = Object.fromEntries(JSON.parse(text).checks.map((check) => [check.id, check]));
    assert.equal(byId.key.status, "problem");
    assert.match(byId.key.detail, /Google sign-in secret/);
    assert.equal(byId["sign-in-google"].status, "problem");
    assert.equal(byId["sign-in-google"].href, "/admin/settings/auth");
    assert.equal(byId["email-out"].status, "ok");
    assert.equal(byId["email-out"].test, "email");
    const hook = checks(byId).find((check) => check.test === "webhook");
    assert.equal(hook.status, "ok");
    function checks(map) { return Object.values(map); }
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "project management shows its connection state and runs a read-only test",
  () =>
    withDatabase(
      staffSession +
        `
    import { randomBytes } from "node:crypto";
    import { encryptWith, sessionKey } from "./apps/server/src/secret";
    const logged = [];
    for (const level of ["log", "info", "warn", "error"]) {
      const original = console[level];
      console[level] = (...args) => { logged.push(args.map(String).join(" ")); original(...args); };
    }
    const sent = [];
    let answer = () => Response.json({ data: { teams: { nodes: [
      { id: "t1", name: "Engineering", states: { nodes: [] } },
      { id: "t2", name: "Design", states: { nodes: [] } },
    ] } } });
    globalThis.fetch = async (url, init = {}) => {
      sent.push({ url: String(url), method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : null, signal: init.signal });
      return answer();
    };
    const row = async () => {
      const res = await app.request("/api/settings/health", { headers });
      assert.equal(res.status, 200);
      const text = await res.text();
      assert.ok(!text.includes("lin_secret_value"));
      return JSON.parse(text).checks.find((check) => check.id === "project-management");
    };
    const runTest = (extra = headers) =>
      app.request("/api/project-management/test", { method: "POST", headers: extra });

    let check = await row();
    assert.equal(check.status, "off");
    assert.equal(check.test, null);
    assert.equal(check.href, "/admin/settings/project-management");
    assert.equal((await runTest()).status, 400);

    const save = (enabled) => app.request("/api/project-management", { method: "PUT", headers,
      body: JSON.stringify({ provider: "linear", secret: "lin_secret_value", config: { teamId: "t1" },
        createMode: "manual", createStatuses: [], statusMap: {}, enabled }) });
    assert.equal((await save(false)).status, 200);
    check = await row();
    assert.equal(check.status, "off");
    assert.equal(check.test, null);

    assert.equal((await save(true)).status, 200);
    check = await row();
    assert.equal(check.status, "ok");
    assert.equal(check.detail, "Connected to Linear.");
    assert.equal(check.test, "project-management");
    assert.equal(check.at, null);

    assert.equal((await app.request("/api/project-management/test", { method: "POST" })).status, 401);
    const role = await db.query("INSERT INTO roles (name, permissions) VALUES (?, ?) RETURNING id")
      .get("Triage", JSON.stringify(["dashboard", "manage_posts", "change_post_status"]));
    const user = await db.query("INSERT INTO users (name, email, role_id) VALUES (?, ?, ?) RETURNING id")
      .get("Triage", "triage@example.test", role.id);
    await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(user.id, role.id);
    const token = crypto.randomUUID();
    await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
      .run(sessionKey(token), user.id, 4102444800);
    const triage = { Cookie: "sid=" + token, "Content-Type": "application/json" };
    assert.equal((await runTest(triage)).status, 403);
    assert.equal(sent.length, 0);

    const worked = await runTest();
    assert.equal(worked.status, 200);
    assert.deepEqual(await worked.json(), { ok: true, message: "Connected to Linear. Found 2 teams." });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, "https://api.linear.app/graphql");
    assert.match(sent[0].body.query, /^\\{ teams/);
    assert.ok(!sent[0].body.query.includes("mutation"));
    assert.ok(sent[0].signal instanceof AbortSignal);

    answer = () => new Response("{}", { status: 401 });
    const failed = await runTest();
    assert.equal(failed.status, 502);
    const failedText = await failed.text();
    assert.ok(!failedText.includes("lin_secret_value"));
    assert.deepEqual(JSON.parse(failedText), { error: "Linear rejected the credentials." });

    answer = () => Response.json({ errors: [{ message: "Team access revoked" }] }, { status: 400 });
    assert.deepEqual(await (await runTest()).json(), { error: "Linear: Team access revoked" });

    await db.query("UPDATE pm_connection SET last_error = ?, last_error_at = ? WHERE id = 1")
      .run("Linear rejected the credentials.", 1700000000);
    check = await row();
    assert.equal(check.status, "problem");
    assert.equal(check.detail, "Last card update failed: Linear rejected the credentials.");
    assert.equal(check.at, 1700000000);
    assert.equal(check.test, "project-management");

    const lost = encryptWith(randomBytes(32), "lin_secret_value");
    await db.query("UPDATE pm_connection SET secret_cipher = ? WHERE id = 1").run(lost);
    const res = await app.request("/api/settings/health", { headers });
    assert.ok(!(await res.clone().text()).includes(lost));
    check = (await res.json()).checks.find((item) => item.id === "project-management");
    assert.equal(check.status, "problem");
    assert.match(check.detail, /Linear credentials can't be read/);
    assert.equal(check.test, null);

    assert.ok(!logged.some((line) => line.includes("lin_secret_value")));
  `,
    ),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "Linear and Jira issue links show their connection state and link to the right page",
  () =>
    withDatabase(
      staffSession +
        `
    import { randomBytes } from "node:crypto";
    import { encryptSecret, encryptWith } from "./apps/server/src/secret";
    const read = async () => {
      const res = await app.request("/api/settings/health", { headers });
      assert.equal(res.status, 200);
      const text = await res.text();
      for (const hidden of ["lin_own_key", "jira_own_token", "pm_linear_key"]) assert.ok(!text.includes(hidden), hidden);
      return Object.fromEntries(JSON.parse(text).checks.map((check) => [check.id, check]));
    };
    let byId = await read();
    assert.equal(byId["linear-issues"].status, "off");
    assert.equal(byId["linear-issues"].test, null);
    assert.equal(byId["jira-issues"].status, "off");

    await db.query("UPDATE workspace SET linear_api_key_cipher = ? WHERE id = 1").run(encryptSecret("lin_own_key"));
    await db.query("UPDATE workspace SET jira_api_token_cipher = ? WHERE id = 1").run(encryptSecret("jira_own_token"));
    byId = await read();
    assert.equal(byId["linear-issues"].status, "ok");
    assert.equal(byId["linear-issues"].test, "linear");
    assert.equal(byId["linear-issues"].href, "/admin/settings/integrations");
    assert.equal(byId["jira-issues"].status, "problem");
    assert.match(byId["jira-issues"].detail, /site and email/);
    assert.equal(byId["jira-issues"].test, null);

    await db.query("UPDATE workspace SET jira_site = 'https://team.atlassian.net', jira_email = 'ops@example.test' WHERE id = 1").run();
    byId = await read();
    assert.equal(byId["jira-issues"].status, "ok");
    assert.equal(byId["jira-issues"].test, "jira");

    await db.query("UPDATE workspace SET linear_webhook_secret_cipher = ? WHERE id = 1").run(encryptWith(randomBytes(32), "x"));
    byId = await read();
    assert.equal(byId["linear-issues"].status, "problem");
    assert.match(byId["linear-issues"].detail, /Linear webhook signing secret/);

    await db.query("UPDATE workspace SET linear_api_key_cipher = '', linear_webhook_secret_cipher = '' WHERE id = 1").run();
    await db.query("INSERT INTO pm_connection (id, provider, enabled, secret_cipher) VALUES (1, 'linear', 1, ?)").run(encryptWith(randomBytes(32), "pm_linear_key"));
    byId = await read();
    assert.equal(byId["linear-issues"].status, "off");
    assert.equal(byId.key.status, "problem");
    assert.equal(byId.key.href, "/admin/settings/project-management");

    await db.query("UPDATE pm_connection SET secret_cipher = ? WHERE id = 1").run(encryptSecret("pm_linear_key"));
    byId = await read();
    assert.equal(byId["linear-issues"].status, "ok");
    assert.match(byId["linear-issues"].detail, /project management key/);
  `,
    ),
);
