import { describe, expect, test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";
import { cleanPreviewUrl, visiblePreviews } from "./previews";
import { githubEvents } from "./progress";

describe("preview links", () => {
  test("only accept plain http and https links", () => {
    expect(cleanPreviewUrl(" https://beta.example.com/app ")).toBe("https://beta.example.com/app");
    expect(cleanPreviewUrl("http://staging.example.com")).toBe("http://staging.example.com/");
    expect(cleanPreviewUrl("javascript:alert(1)")).toBeNull();
    expect(cleanPreviewUrl("ftp://example.com")).toBeNull();
    expect(cleanPreviewUrl("https://user:pass@example.com")).toBeNull();
    expect(cleanPreviewUrl("not a link")).toBeNull();
    expect(cleanPreviewUrl(`https://example.com/${"a".repeat(600)}`)).toBeNull();
  });

  test("hide follower previews from everyone else", () => {
    const rows = [
      { id: 1, post_id: 1, label: "Open", url: "https://a.test/", public: 1, created_at: 1 },
      { id: 2, post_id: 1, label: "Beta", url: "https://b.test/", public: 0, created_at: 2 },
    ];
    expect(visiblePreviews(rows, false, false).map((row) => row.id)).toEqual([1]);
    expect(visiblePreviews(rows, false, true).map((row) => row.id)).toEqual([1, 2]);
    expect(visiblePreviews(rows, true, false).map((row) => row.id)).toEqual([1, 2]);
  });

  test("github events use the state change time", () => {
    const base = {
      id: 3,
      post_id: 1,
      owner: "acme",
      repo: "app",
      url: "https://github.com/acme/app/pull/7",
      public: 0,
      title: "Dark mode",
      fetched_at: 500,
      fetch_error: "",
      created_at: 100,
    };
    const pull = githubEvents({
      ...base,
      kind: "pull",
      ref: "7",
      state: "merged",
      state_changed_at: 300,
    });
    expect(pull.map((item) => [item.kind, item.at, item.staffOnly])).toEqual([
      ["linked", 100, true],
      ["merged", 300, true],
    ]);
    const open = githubEvents({ ...base, kind: "pull", ref: "7", state: "open" });
    expect(open.map((item) => item.kind)).toEqual(["linked"]);
    const release = githubEvents({
      ...base,
      kind: "release",
      ref: "v2",
      public: 1,
      state: "released",
      state_changed_at: null,
    });
    expect(release.map((item) => [item.kind, item.at, item.staffOnly])).toEqual([
      ["linked", 100, false],
      ["released", 500, false],
    ]);
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff share previews, invite testers, and see a progress timeline",
  () =>
    withDatabase(`
    ${staffSession}
    import { createHmac } from "node:crypto";
    import { env } from "./apps/server/src/env";
    import { sessionKey } from "./apps/server/src/secret";
    import { deliverAnnouncements } from "./apps/server/src/deliveries";
    import { setEnabledKinds } from "./apps/server/src/mailpolicy";
    const sent = [];
    const mergedAt = new Date(Date.now() + 5000).toISOString();
    globalThis.fetch = async (url, options) => {
      if (String(url).includes("api.github.com")) {
        return Response.json({ title: "Add dark mode", state: "closed", merged: true, merged_at: mergedAt });
      }
      sent.push(JSON.parse(options.body));
      return Response.json({ id: "ok" });
    };
    env.postboundApiKey = "fixture"; env.postboundFrom = "staff@example.test";
    await db.exec("UPDATE workspace SET postbound_enabled = 1");
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas')");
    const people = {};
    for (const name of ["author", "voter", "muted", "stranger"]) {
      const user = await db.query("INSERT INTO users (name,email) VALUES (?, ?) RETURNING id").get(name, name + "@example.test");
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id,user_id,expires_at) VALUES (?,?,?)").run(sessionKey(token), user.id, 4102444800);
      people[name] = { id: user.id, headers: { Cookie: "sid=" + token + "; vid=visitor" + user.id + "abcdefghijkl", "Content-Type": "application/json" } };
    }
    const call = (who, method, path, body) => app.request("http://localhost/api" + path, {
      method, headers: who === "staff" ? headers : who === "guest" ? {} : people[who].headers, body: body && JSON.stringify(body),
    });
    const created = await call("author", "POST", "/posts", { board: "ideas", title: "Dark mode" });
    const post = (await created.json()).id;
    await call("voter", "POST", "/posts/" + post + "/vote");
    await call("muted", "POST", "/posts/" + post + "/vote");
    await db.query("UPDATE users SET email_updates = 0 WHERE id = ?").run(people.muted.id);
    const base = "/posts/" + post;

    assert.equal((await call("voter", "POST", base + "/previews", { label: "Beta", url: "https://beta.example.com" })).status, 403);
    assert.equal((await call("staff", "POST", base + "/previews", { label: "Beta", url: "javascript:alert(1)" })).status, 400);
    assert.equal((await call("staff", "POST", base + "/previews/invite")).status, 400);
    const beta = await call("staff", "POST", base + "/previews", { label: "Beta build", url: "https://beta.example.com/app" });
    assert.equal(beta.status, 201);
    const betaId = (await beta.json()).id;
    await call("staff", "POST", base + "/previews", { label: "Docs", url: "https://docs.example.com", public: true });

    const labels = async (who) => (await (await call(who, "GET", base + "/previews")).json()).previews.map((p) => p.label);
    assert.deepEqual(await labels("guest"), ["Docs"]);
    assert.deepEqual(await labels("stranger"), ["Docs"]);
    assert.deepEqual(await labels("voter"), ["Beta build", "Docs"]);
    assert.deepEqual(await labels("author"), ["Beta build", "Docs"]);
    assert.equal((await (await call("voter", "GET", base + "/previews")).json()).invite, null);
    const staffPreviews = await (await call("staff", "GET", base + "/previews")).json();
    assert.equal(staffPreviews.invite.audience, 3);
    assert.equal(staffPreviews.invite.last, null);

    assert.equal((await (await call("voter", "GET", base + "/github")).json()).validation.open, false);
    assert.equal((await call("stranger", "POST", base + "/previews/invite")).status, 403);
    const invited = await call("staff", "POST", base + "/previews/invite");
    assert.equal(invited.status, 200, await invited.clone().text());
    assert.deepEqual(await invited.json(), { ok: true, notified: 3, emailed: true });
    const noticed = await db.query("SELECT user_id FROM notifications WHERE kind = 'testing' ORDER BY user_id").all();
    assert.deepEqual(noticed.map((row) => row.user_id), [people.author.id, people.voter.id, people.muted.id]);
    assert.equal((await call("staff", "POST", base + "/previews/invite")).status, 429);
    const bell = await (await call("voter", "GET", "/notifications")).json();
    assert.ok(JSON.stringify(bell).includes('"kind":"testing"'));

    const view = await (await call("voter", "GET", base + "/github")).json();
    assert.equal(view.validation.open, true);
    assert.equal(view.validation.phase, "testing");
    assert.equal((await call("voter", "PUT", base + "/validation", { answer: "partly" })).status, 200);
    assert.equal((await call("stranger", "PUT", base + "/validation", { answer: "yes" })).status, 403);

    await setEnabledKinds({ testing: false });
    await db.exec("DELETE FROM post_test_invites");
    await call("staff", "POST", base + "/previews/invite");
    sent.length = 0;
    await deliverAnnouncements();
    assert.equal(sent.length, 0);
    await setEnabledKinds({ testing: true });
    await db.exec("DELETE FROM post_test_invites");
    await call("staff", "POST", base + "/previews/invite");
    await deliverAnnouncements();
    const recipients = sent.map((mail) => mail.to).sort();
    assert.deepEqual(recipients, ["author@example.test", "voter@example.test"]);
    assert.ok(sent.every((mail) => mail.subject === "Try it out: Dark mode"));
    assert.ok(sent.every((mail) => mail.html.includes("/unsubscribe/")));

    assert.equal((await call("staff", "PATCH", base + "/previews/" + betaId, { url: "data:text/html,hi" })).status, 400);
    assert.equal((await call("staff", "PATCH", base + "/previews/" + betaId, { public: true })).status, 200);
    assert.deepEqual(await labels("guest"), ["Beta build", "Docs"]);

    await call("staff", "POST", base + "/github", { url: "https://github.com/acme/app/pull/7" });
    await call("staff", "PATCH", base, { status: "complete" });
    await call("voter", "PUT", base + "/validation", { answer: "yes" });

    const staffTimeline = (await (await call("staff", "GET", base + "/progress")).json()).items;
    const kinds = staffTimeline.map((item) => item.kind);
    assert.equal(kinds[0], "created");
    assert.ok(kinds.includes("linked") && kinds.includes("merged") && kinds.includes("preview"));
    assert.ok(kinds.includes("invited") && kinds.includes("shipped") && kinds.includes("validation"));
    assert.ok(!kinds.includes("status"));
    const merged = staffTimeline.find((item) => item.kind === "merged");
    assert.equal(merged.at, Math.floor(Date.parse(mergedAt) / 1000));
    assert.equal(merged.staffOnly, true);
    for (let i = 1; i < staffTimeline.length; i++) assert.ok(staffTimeline[i - 1].at <= staffTimeline[i].at);
    assert.equal(staffTimeline.find((item) => item.kind === "validation").detail, "1 yes, 0 partly, 0 not yet");

    const guestTimeline = (await (await call("guest", "GET", base + "/progress")).json()).items;
    assert.ok(guestTimeline.every((item) => !item.staffOnly));
    assert.ok(!guestTimeline.some((item) => ["linked", "merged", "validation"].includes(item.kind)));
    assert.ok(guestTimeline.some((item) => item.kind === "shipped"));
    assert.ok(!JSON.stringify(guestTimeline).includes("notified"));
    assert.equal((await call("guest", "GET", "/posts/999999/progress")).status, 404);
  `),
);
