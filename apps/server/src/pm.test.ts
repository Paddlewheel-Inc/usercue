import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "suggestions create and move cards in Linear, Jira, and ClickUp",
  () =>
    withDatabase(`
    ${staffSession}
    const sent = [];
    let fail = false;
    let reject = null;
    globalThis.fetch = async (url, init = {}) => {
      const target = new URL(String(url));
      const body = init.body ? JSON.parse(init.body) : null;
      sent.push({ host: target.host, path: target.pathname, method: init.method ?? "GET", auth: init.headers?.Authorization, body });
      if (fail) return new Response("{}", { status: 401 });
      if (reject) return Response.json(reject, { status: 400 });
      if (target.host === "api.linear.app") {
        if (body.query.startsWith("{ teams")) {
          return Response.json({ data: { teams: { nodes: [
            { id: "team1", name: "Engineering", states: { nodes: [{ id: "st-planned", name: "Planned" }, { id: "st-done", name: "Done" }] } },
          ] } } });
        }
        if (body.query.includes("issueCreate")) {
          return Response.json({ data: { issueCreate: { issue: { id: "lin-1", identifier: "ENG-1", url: "https://linear.app/acme/issue/ENG-1" } } } });
        }
        return Response.json({ data: { issueUpdate: { success: true } } });
      }
      if (target.host === "acme.atlassian.net") {
        if (target.pathname === "/rest/api/3/issue") return Response.json({ id: "10001", key: "FB-7" });
        if (target.pathname.endsWith("/transitions") && (init.method ?? "GET") === "GET") {
          return Response.json({ transitions: [{ id: "31", to: { name: "Done" } }] });
        }
        return new Response(null, { status: 204 });
      }
      if (target.host === "api.clickup.com") {
        if (target.pathname.endsWith("/task")) return Response.json({ id: "abc123", url: "https://app.clickup.com/t/abc123" });
        return Response.json({});
      }
      return new Response("{}", { status: 500 });
    };
    const call = async (method, path, body) => {
      const res = await app.request("http://localhost/api" + path, { method, headers, body: body && JSON.stringify(body) });
      return { status: res.status, json: await res.json() };
    };
    const newPost = async (title) => (await call("POST", "/posts", { board: "feature-requests", title })).json.id;
    const card = async (id) => (await call("GET", "/posts/" + id + "/card")).json.card;
    const waitFor = async (check) => {
      for (let i = 0; i < 40; i++) {
        if (await check()) return;
        await Bun.sleep(25);
      }
      throw new Error("timed out");
    };
    const base = { createStatuses: [], statusMap: {}, enabled: true };

    assert.deepEqual((await call("GET", "/project-management")).json, { connected: false });

    const linear = await call("PUT", "/project-management", {
      ...base, provider: "linear", secret: "lin_api_key_123", config: { teamId: "team1" },
      createMode: "created", statusMap: { planned: "st-planned" },
    });
    assert.equal(linear.status, 200);
    assert.equal(linear.json.secretSet, true);
    assert.ok(!JSON.stringify(linear.json).includes("lin_api_key_123"));
    const options = await call("POST", "/project-management/options");
    assert.deepEqual(options.json.targets, [{ id: "team1", name: "Engineering" }]);
    assert.deepEqual(options.json.states.map((s) => s.id), ["st-planned", "st-done"]);

    const first = await newPost("Dark mode");
    await waitFor(async () => (await card(first)) !== null);
    assert.deepEqual(await card(first), { ...(await card(first)), provider: "linear", key: "ENG-1", url: "https://linear.app/acme/issue/ENG-1" });
    const create = sent.find((item) => item.body?.query?.includes("issueCreate"));
    assert.equal(create.auth, "lin_api_key_123");
    assert.equal(create.body.variables.input.teamId, "team1");
    assert.equal(create.body.variables.input.title, "Dark mode");
    assert.match(create.body.variables.input.description, /From UserCue \\(1 vote\\): http:\\/\\/localhost\\/post\\//);

    sent.length = 0;
    await call("PATCH", "/posts/" + first, { status: "planned" });
    await waitFor(() => sent.some((item) => item.body?.query?.includes("issueUpdate")));
    assert.deepEqual(sent.find((item) => item.body?.query?.includes("issueUpdate")).body.variables, { id: "lin-1", stateId: "st-planned" });

    const switched = await call("PUT", "/project-management", {
      ...base, provider: "jira", config: { site: "https://acme.atlassian.net" }, createMode: "manual",
    });
    assert.equal(switched.status, 400);
    const jira = await call("PUT", "/project-management", {
      ...base, provider: "jira", secret: "jira-token-xyz",
      config: { site: "https://acme.atlassian.net", email: "pm@example.test", projectKey: "FB", issueType: "Story" },
      createMode: "status", createStatuses: ["complete"], statusMap: { complete: "Done" },
    });
    assert.equal(jira.status, 200);
    const second = await newPost("Export to CSV");
    await Bun.sleep(100);
    assert.equal(await card(second), null);
    sent.length = 0;
    await call("PATCH", "/posts/" + second, { status: "complete" });
    await waitFor(() => sent.some((item) => item.method === "POST" && item.path.endsWith("/transitions")));
    const issue = sent.find((item) => item.path === "/rest/api/3/issue");
    assert.equal(issue.auth, "Basic " + btoa("pm@example.test:jira-token-xyz"));
    assert.deepEqual(issue.body.fields.project, { key: "FB" });
    assert.deepEqual(issue.body.fields.issuetype, { name: "Story" });
    assert.equal((await card(second)).url, "https://acme.atlassian.net/browse/FB-7");
    assert.deepEqual(sent.find((item) => item.method === "POST" && item.path.endsWith("/transitions")).body, { transition: { id: "31" } });

    await call("PUT", "/project-management", {
      ...base, provider: "clickup", secret: "pk_clickup_token", config: { listId: "901" }, createMode: "manual",
    });
    const third = await newPost("Slack app");
    await Bun.sleep(100);
    assert.equal(await card(third), null);
    const made = await call("POST", "/posts/" + third + "/card");
    assert.equal(made.status, 200);
    assert.equal(made.json.card.url, "https://app.clickup.com/t/abc123");
    assert.equal(sent.find((item) => item.path === "/api/v2/list/901/task").auth, "pk_clickup_token");
    assert.equal((await call("DELETE", "/posts/" + third + "/card")).json.card, null);

    fail = true;
    const failed = await call("POST", "/posts/" + third + "/card");
    assert.equal(failed.status, 502);
    assert.match(failed.json.error, /rejected the credentials/);
    assert.match((await call("GET", "/project-management")).json.lastError, /ClickUp rejected/);

    fail = false;
    reject = { err: "List not found", ECODE: "ITEM_015" };
    const refused = await call("POST", "/posts/" + third + "/card");
    assert.equal(refused.json.error, "ClickUp: List not found");
    reject = null;
    const resaved = await call("PUT", "/project-management", {
      ...base, provider: "clickup", config: { listId: "901" }, createMode: "manual",
    });
    assert.equal(resaved.json.lastError, "");
    fail = true;

    assert.equal((await call("DELETE", "/project-management")).json.connected, false);
    assert.equal((await call("POST", "/posts/" + third + "/card")).status, 502);
  `),
  30000,
);
