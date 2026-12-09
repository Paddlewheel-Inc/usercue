import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { staffSession, withDatabase } from "../test/database";
import {
  freshLinearTimestamp,
  jiraState,
  linearState,
  normaliseJiraSite,
  parseIssueRef,
  verifyLinearSignature,
} from "./trackers";

describe("issue tracker links", () => {
  test("parse Linear and Jira links and keys", () => {
    expect(parseIssueRef("https://linear.app/acme/issue/ABC-123/dark-mode")).toEqual({
      provider: "linear",
      key: "ABC-123",
    });
    expect(parseIssueRef("https://linear.app/acme/issue/abc-7")?.key).toBe("ABC-7");
    expect(parseIssueRef("https://acme.atlassian.net/browse/PROJ-42")).toEqual({
      provider: "jira",
      key: "PROJ-42",
      host: "acme.atlassian.net",
    });
    expect(
      parseIssueRef(
        "https://acme.atlassian.net/jira/software/projects/PROJ/boards/1?selectedIssue=PROJ-9",
      ),
    ).toEqual({ provider: "jira", key: "PROJ-9", host: "acme.atlassian.net" });
    expect(parseIssueRef("abc-12")).toEqual({ provider: null, key: "ABC-12" });
    expect(parseIssueRef(" MY_PROJ-3 ")).toEqual({ provider: "jira", key: "MY_PROJ-3" });
    expect(parseIssueRef("LONGPROJECTKEY-3")).toEqual({
      provider: "jira",
      key: "LONGPROJECTKEY-3",
    });
  });

  test("reject junk references", () => {
    for (const junk of [
      "",
      "hello",
      "ABC-0",
      "ABC-",
      "-12",
      "1ABC-2",
      "ABC 12",
      "javascript:alert(1)",
      "https://evil.example.com/browse/ABC-1",
      "https://linear.app.evil.example.com/acme/issue/ABC-1",
      "https://linear.app/acme/project/ABC-1",
      "https://linear.app/acme/issue/not-a-key",
      "https://acme.atlassian.net.evil.example.com/browse/ABC-1",
      "https://acme.atlassian.net:8443/browse/ABC-1",
      "https://user:pass@acme.atlassian.net/browse/ABC-1",
      "https://acme.atlassian.net/browse/ABC-1/../../admin",
      "ftp://acme.atlassian.net/browse/ABC-1",
      `ABC-${"1".repeat(20)}`,
    ]) {
      expect(parseIssueRef(junk)).toBeNull();
    }
  });

  test("validate the Jira site strictly", () => {
    expect(normaliseJiraSite("https://acme.atlassian.net")).toBe("https://acme.atlassian.net");
    expect(normaliseJiraSite(" https://Acme.atlassian.net/jira/your-work ")).toBe(
      "https://acme.atlassian.net",
    );
    for (const bad of [
      "http://acme.atlassian.net",
      "https://atlassian.net",
      "https://acme.atlassian.net.evil.example.com",
      "https://evil.example.com",
      "https://127.0.0.1",
      "https://localhost",
      "https://169.254.169.254",
      "https://acme.atlassian.net:444",
      "https://user:pw@acme.atlassian.net",
      "https://-acme.atlassian.net",
      "acme.atlassian.net",
      "",
    ]) {
      expect(normaliseJiraSite(bad)).toBeNull();
    }
  });

  test("map states", () => {
    expect(linearState("triage")).toBe("backlog");
    expect(linearState("backlog")).toBe("backlog");
    expect(linearState("unstarted")).toBe("todo");
    expect(linearState("started")).toBe("in_progress");
    expect(linearState("completed")).toBe("done");
    expect(linearState("canceled")).toBe("canceled");
    expect(linearState("weird")).toBe("");
    expect(jiraState("new")).toBe("todo");
    expect(jiraState("indeterminate")).toBe("in_progress");
    expect(jiraState("done")).toBe("done");
    expect(jiraState(undefined)).toBe("");
  });

  test("verify Linear signatures and timestamps", () => {
    const body = '{"type":"Issue"}';
    const sig = createHmac("sha256", "lin_wh_secret").update(body).digest("hex");
    expect(verifyLinearSignature("lin_wh_secret", body, sig)).toBe(true);
    expect(verifyLinearSignature("lin_wh_secret", `${body} `, sig)).toBe(false);
    expect(verifyLinearSignature("other", body, sig)).toBe(false);
    expect(verifyLinearSignature("lin_wh_secret", body, "")).toBe(false);
    expect(verifyLinearSignature("lin_wh_secret", body, `sha256=${sig}`)).toBe(false);
    expect(verifyLinearSignature("lin_wh_secret", body, sig.slice(0, 10))).toBe(false);
    const now = 1_800_000_000_000;
    expect(freshLinearTimestamp(now - 30_000, now)).toBe(true);
    expect(freshLinearTimestamp(now - 61_000, now)).toBe(false);
    expect(freshLinearTimestamp(now + 61_000, now)).toBe(false);
    expect(freshLinearTimestamp(String(now), now)).toBe(false);
    expect(freshLinearTimestamp(undefined, now)).toBe(false);
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff link Linear and Jira issues, with webhooks, permissions, and no leaked secrets",
  () =>
    withDatabase(
      staffSession +
        `
    import { createHmac } from "node:crypto";
    import { sessionKey } from "./apps/server/src/secret";
    const LINEAR_KEY = "lin_api_supersecret_value";
    const JIRA_TOKEN = "jira_supersecret_token";
    const SIGNING = "lin_wh_supersecret_signing";
    const linear = {
      "ABC-12": { id: "uuid-abc-12", identifier: "ABC-12", title: "Dark mode", url: "https://linear.app/acme/issue/ABC-12/dark-mode", completedAt: "2026-01-02T00:00:00Z", canceledAt: null, state: { name: "Shipped", type: "completed" } },
    };
    linear["uuid-abc-12"] = linear["ABC-12"];
    const jira = {
      "PROJ-7": { id: "10007", key: "PROJ-7", fields: { summary: "Export to CSV", status: { name: "In Review", statusCategory: { key: "indeterminate" } } } },
    };
    const calls = [];
    globalThis.fetch = async (url, init) => {
      url = String(url);
      calls.push({ url, auth: init?.headers?.Authorization ?? null });
      if (url === "https://api.linear.app/graphql") {
        if (init.headers.Authorization !== LINEAR_KEY) {
          return Response.json({ errors: [{ message: "Authentication required", extensions: { code: "AUTHENTICATION_ERROR" } }] }, { status: 400 });
        }
        const body = JSON.parse(init.body);
        if (body.query.includes("viewer")) return Response.json({ data: { viewer: { name: "Sam" }, organization: { name: "Acme" } } });
        const issue = linear[body.variables.id];
        if (!issue) return Response.json({ errors: [{ message: "Entity not found: Issue" }], data: null });
        return Response.json({ data: { issue } });
      }
      if (url.startsWith("https://acme.atlassian.net/rest/api/3/")) {
        const expected = "Basic " + Buffer.from("sam@example.test:" + JIRA_TOKEN).toString("base64");
        if (init.headers.Authorization !== expected) return new Response("{}", { status: 401 });
        if (url.endsWith("/myself")) return Response.json({ displayName: "Sam" });
        const key = decodeURIComponent(url.split("/issue/")[1].split("?")[0]);
        const issue = jira[key] ?? Object.values(jira).find((item) => item.id === key);
        return issue ? Response.json(issue) : Response.json({ errorMessages: ["Issue does not exist"] }, { status: 404 });
      }
      throw new Error("unexpected fetch " + url);
    };
    const seen = [];
    const call = async (path, init = {}, who = headers) => {
      const res = await app.request("/api" + path, { ...init, headers: { ...who, ...(init.headers ?? {}) } });
      const text = await res.text();
      seen.push(text);
      let json = null;
      try { json = JSON.parse(text); } catch {}
      return { status: res.status, json };
    };
    const board = await db.query("SELECT id FROM boards ORDER BY id LIMIT 1").get();
    const post = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Dark mode', 'Guest') RETURNING id").get(board.id);
    const base = "/posts/" + post.id;
    const json = (body) => ({ method: "POST", body: JSON.stringify(body) });

    assert.equal((await call(base + "/issues", json({ ref: "ABC-12" }))).status, 400);

    let res = await call("/trackers/linear", { method: "PATCH", body: JSON.stringify({ apiKey: LINEAR_KEY }) });
    assert.equal(res.status, 200);
    assert.equal(res.json.linear.apiKeySet, true);
    const stored = await db.query("SELECT linear_api_key_cipher, linear_api_key_hash FROM workspace WHERE id = 1").get();
    assert.ok(stored.linear_api_key_cipher && !stored.linear_api_key_cipher.includes(LINEAR_KEY));

    for (const site of ["https://evil.example.com", "http://acme.atlassian.net", "https://127.0.0.1", "https://acme.atlassian.net.evil.example.com"]) {
      res = await call("/trackers/jira", { method: "PATCH", body: JSON.stringify({ site }) });
      assert.equal(res.status, 400, site);
    }
    res = await call("/trackers/jira", { method: "PATCH", body: JSON.stringify({ site: "https://acme.atlassian.net/jira/your-work", email: "sam@example.test", apiToken: JIRA_TOKEN }) });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.jira, { site: "https://acme.atlassian.net", email: "sam@example.test", apiTokenSet: true, usesProjectManagementToken: false, webhookSecretSet: false });

    res = await call("/trackers/linear/test", { method: "POST" });
    assert.deepEqual(res.json, { ok: true, message: "Connected to Acme as Sam." });
    assert.equal(calls.at(-1).auth, LINEAR_KEY);
    res = await call("/trackers/jira/test", { method: "POST" });
    assert.deepEqual(res.json, { ok: true, message: "Connected to acme.atlassian.net as Sam." });

    assert.equal((await call(base + "/issues", json({ ref: "ABC-12" }))).status, 400);
    assert.equal((await call(base + "/issues", json({ ref: "not an issue" }))).status, 400);
    res = await call(base + "/issues", json({ ref: "ABC-99", provider: "linear" }));
    assert.equal(res.status, 400);
    assert.equal(res.json.error, "Not found in Linear.");
    res = await call(base + "/issues", json({ ref: "https://other.atlassian.net/browse/PROJ-7" }));
    assert.equal(res.status, 400);
    res = await call(base + "/issues", json({ ref: "https://linear.app/acme/issue/ABC-12", provider: "jira" }));
    assert.equal(res.status, 400);

    let page = await call(base + "/github");
    assert.equal(page.json.shippable, false);
    assert.deepEqual(page.json.trackers, { linear: true, jira: true });

    res = await call(base + "/issues", json({ ref: "abc-12", provider: "linear" }));
    assert.equal(res.status, 201, JSON.stringify(res.json));
    const linearLink = res.json;
    assert.equal(linearLink.provider, "linear");
    assert.equal(linearLink.key, "ABC-12");
    assert.equal(linearLink.title, "Dark mode");
    assert.equal(linearLink.state, "done");
    assert.equal(linearLink.stateName, "Shipped");
    assert.equal(linearLink.url, "https://linear.app/acme/issue/ABC-12/dark-mode");
    assert.equal(linearLink.public, false);
    assert.equal((await call(base + "/issues", json({ ref: "https://linear.app/acme/issue/ABC-12" }))).status, 409);

    res = await call(base + "/issues", json({ ref: "https://acme.atlassian.net/browse/PROJ-7", public: true }));
    assert.equal(res.status, 201, JSON.stringify(res.json));
    assert.equal(res.json.state, "in_progress");
    assert.equal(res.json.url, "https://acme.atlassian.net/browse/PROJ-7");
    const jiraLink = res.json;

    page = await call(base + "/github");
    assert.equal(page.json.issues.length, 2);
    assert.equal(page.json.shippable, true);
    assert.deepEqual(page.json.links, []);
    const guest = await call(base + "/github", {}, {});
    assert.equal(guest.json.issues.length, 1);
    assert.equal(guest.json.issues[0].key, "PROJ-7");
    assert.equal(guest.json.shippable, false);
    assert.equal(guest.json.trackers, null);

    const progress = await call(base + "/progress");
    const titles = progress.json.items.map((item) => item.title);
    assert.ok(titles.includes("Linear issue linked"), titles.join());
    assert.ok(titles.includes("Linear issue done"), titles.join());
    assert.ok(titles.includes("Jira issue linked"), titles.join());
    const guestProgress = await call(base + "/progress", {}, {});
    assert.deepEqual(guestProgress.json.items.map((item) => item.title).filter((t) => t.includes("issue")), ["Jira issue linked"]);

    const v1Key = (await call("/settings/api-keys", json({ name: "CI", permissions: ["dashboard", "manage_posts", "view_development"] }))).json;
    const apiHeaders = { Authorization: "Bearer " + v1Key.key, "Content-Type": "application/json" };
    const v1 = await app.request("/api/v1" + base + "/github", { headers: apiHeaders });
    assert.equal(v1.status, 200);
    assert.equal((await v1.json()).issues.length, 2);

    async function person(name, perms) {
      const role = await db.query("INSERT INTO roles (name, permissions) VALUES (?, ?) RETURNING id").get(name, JSON.stringify(perms));
      const user = await db.query("INSERT INTO users (name, email, role_id) VALUES (?, ?, ?) RETURNING id").get(name, name + "@example.test", role.id);
      await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(user.id, role.id);
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), user.id, 4102444800);
      return { Cookie: "sid=" + token, "Content-Type": "application/json" };
    }
    const editor = await person("Editor", ["dashboard", "manage_posts"]);
    const viewer = await person("Viewer", ["dashboard", "view_development"]);
    for (const who of [editor, viewer, {}]) {
      assert.ok([401, 403].includes((await call(base + "/issues", json({ ref: "PROJ-7", provider: "jira" }), who)).status));
      assert.ok([401, 403].includes((await call(base + "/issues/" + jiraLink.id, { method: "PATCH", body: JSON.stringify({ public: false }) }, who)).status));
      assert.ok([401, 403].includes((await call(base + "/issues/" + jiraLink.id, { method: "DELETE" }, who)).status));
      assert.ok([401, 403].includes((await call("/trackers/settings", {}, who)).status));
    }
    const editorView = await call(base + "/github", {}, editor);
    assert.equal(editorView.json.issues.length, 1);
    const viewerView = await call(base + "/github", {}, viewer);
    assert.equal(viewerView.json.issues.length, 2);

    await db.query("UPDATE posts SET visibility = 'staff' WHERE id = ?").run(post.id);
    const hidden = await call(base + "/github", {}, {});
    assert.equal(hidden.status, 404);
    await db.query("UPDATE posts SET visibility = 'public' WHERE id = ?").run(post.id);

    const linearBody = (timestamp, state) => JSON.stringify({ action: "update", type: "Issue", data: { id: "uuid-abc-12", identifier: "ABC-12", state }, webhookTimestamp: timestamp });
    const hmac = (body, key) => createHmac("sha256", key).update(body).digest("hex");
    const hook = (path, body, extra) => app.request(path, { method: "POST", headers: { "Content-Type": "application/json", ...extra }, body });
    let body = linearBody(Date.now());
    assert.equal((await hook("/api/linear/webhook", body, { "Linear-Signature": hmac(body, SIGNING) })).status, 404);
    res = await call("/trackers/linear", { method: "PATCH", body: JSON.stringify({ webhookSecret: SIGNING }) });
    assert.equal(res.json.linear.webhookSecretSet, true);
    linear["ABC-12"].state = { name: "In Progress", type: "started" };
    assert.equal((await hook("/api/linear/webhook", body, {})).status, 401);
    assert.equal((await hook("/api/linear/webhook", body, { "Linear-Signature": hmac(body, "wrong") })).status, 401);
    const tampered = body.replace("update", "remove");
    assert.equal((await hook("/api/linear/webhook", tampered, { "Linear-Signature": hmac(body, SIGNING) })).status, 401);
    const stale = linearBody(Date.now() - 5 * 60_000);
    assert.equal((await hook("/api/linear/webhook", stale, { "Linear-Signature": hmac(stale, SIGNING) })).status, 401);
    let row = await db.query("SELECT state FROM post_issue_links WHERE provider = 'linear'").get();
    assert.equal(row.state, "done");
    const good = await hook("/api/linear/webhook", body, { "Linear-Signature": hmac(body, SIGNING) });
    assert.deepEqual(await good.json(), { ok: true, updated: 1 });
    row = await db.query("SELECT state, state_name FROM post_issue_links WHERE provider = 'linear'").get();
    assert.deepEqual(row, { state: "in_progress", state_name: "In Progress" });

    const jiraBody = JSON.stringify({ webhookEvent: "jira:issue_updated", timestamp: Date.now(), issue: { id: "10007", key: "PROJ-7" } });
    assert.equal((await hook("/api/jira/webhook", jiraBody, { "X-Hub-Signature": "sha256=" + hmac(jiraBody, "x") })).status, 404);
    const jiraSecret = (await call("/trackers/jira/webhook-secret", { method: "POST" })).json.secret;
    assert.ok(jiraSecret.length >= 32);
    jira["PROJ-7"].fields.status = { name: "Released", statusCategory: { key: "done" } };
    assert.equal((await hook("/api/jira/webhook", jiraBody, { "X-Hub-Signature": "sha256=" + hmac(jiraBody, "wrong") })).status, 401);
    assert.equal((await hook("/api/jira/webhook", jiraBody, {})).status, 401);
    const jiraGood = await hook("/api/jira/webhook", jiraBody, { "X-Hub-Signature": "sha256=" + hmac(jiraBody, jiraSecret) });
    assert.deepEqual(await jiraGood.json(), { ok: true, updated: 1 });
    page = await call(base + "/github", {}, {});
    assert.equal(page.json.issues[0].state, "done");
    assert.equal(page.json.shippable, true);

    const settings = await call("/trackers/settings");
    assert.equal(settings.json.jira.webhookSecretSet, true);
    const backup = await app.request("/api/backup", { headers });
    assert.equal(backup.status, 200);
    const backupText = await backup.text();
    const doc = JSON.parse(backupText);
    assert.equal(doc.tables.post_issue_links.length, 2);
    for (const key of Object.keys(doc.settings)) {
      assert.ok(!key.startsWith("linear_") && !key.startsWith("jira_"), key);
    }
    for (const secret of [LINEAR_KEY, JIRA_TOKEN, SIGNING, jiraSecret]) {
      assert.ok(!backupText.includes(secret), "backup leaked " + secret);
    }
    for (const secret of [LINEAR_KEY, JIRA_TOKEN, SIGNING]) {
      for (const text of seen) assert.ok(!text.includes(secret), "response leaked a secret: " + text);
    }

    res = await call(base + "/issues/" + linearLink.id, { method: "DELETE" });
    assert.equal(res.status, 200);
    res = await call("/trackers/linear", { method: "PATCH", body: JSON.stringify({ apiKey: null, webhookSecret: null }) });
    assert.deepEqual(res.json.linear, { apiKeySet: false, usesProjectManagementKey: false, webhookSecretSet: false });
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "cards made by project management are tracked and reuse its credentials",
  () =>
    withDatabase(
      staffSession +
        `
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      assert.equal(init.headers.Authorization, "lin_api_pm_key");
      if (body.query.includes("issueCreate")) {
        return Response.json({ data: { issueCreate: { issue: { id: "uuid-1", identifier: "ENG-5", url: "https://linear.app/acme/issue/ENG-5" } } } });
      }
      return Response.json({ data: { issue: { id: "uuid-1", identifier: "ENG-5", title: "Card", url: "https://linear.app/acme/issue/ENG-5", completedAt: null, canceledAt: null, state: { name: "Todo", type: "unstarted" } } } });
    };
    const put = await app.request("/api/project-management", { method: "PUT", headers, body: JSON.stringify({ provider: "linear", secret: "lin_api_pm_key", config: { teamId: "team" }, createMode: "manual", createStatuses: [], statusMap: {}, enabled: true }) });
    assert.equal(put.status, 200, await put.clone().text());
    const settings = await (await app.request("/api/trackers/settings", { headers })).json();
    assert.equal(settings.linear.usesProjectManagementKey, true);
    assert.equal(settings.linear.apiKeySet, false);
    const board = await db.query("SELECT id FROM boards ORDER BY id LIMIT 1").get();
    const post = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Card', 'Guest') RETURNING id").get(board.id);
    const made = await app.request("/api/posts/" + post.id + "/card", { method: "POST", headers });
    assert.equal(made.status, 200, await made.clone().text());
    const refreshed = await (await app.request("/api/posts/" + post.id + "/issues/refresh", { method: "POST", headers })).json();
    assert.equal(refreshed.length, 1);
    assert.equal(refreshed[0].key, "ENG-5");
    assert.equal(refreshed[0].state, "todo");
    assert.equal(refreshed[0].public, false);
  `,
    ),
);
