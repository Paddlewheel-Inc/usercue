import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { staffSession, withDatabase } from "../test/database";
import { parseGithubUrl, pullState, releaseState, verifyGithubSignature } from "./github";

describe("github links", () => {
  test("parse issue, pull request, and release urls", () => {
    expect(parseGithubUrl("https://github.com/Acme/Widgets/issues/12")).toEqual({
      kind: "issue",
      owner: "acme",
      repo: "widgets",
      ref: "12",
    });
    expect(parseGithubUrl("https://github.com/acme/widgets/pull/7/files")?.kind).toBe("pull");
    expect(parseGithubUrl("https://github.com/acme/widgets/releases/tag/v1.2.0")).toEqual({
      kind: "release",
      owner: "acme",
      repo: "widgets",
      ref: "v1.2.0",
    });
    expect(parseGithubUrl("https://gitlab.com/acme/widgets/issues/1")).toBeNull();
    expect(parseGithubUrl("https://github.com/acme/widgets")).toBeNull();
    expect(parseGithubUrl("https://github.com/acme/widgets/issues/abc")).toBeNull();
    expect(parseGithubUrl("not a url")).toBeNull();
    expect(
      parseGithubUrl("https://github.com/acme/widgets/releases/tag/x%2F..%2F..%2F..%2Fuser"),
    ).toBeNull();
    expect(parseGithubUrl("https://github.com/acme/widgets/releases/tag/release%2Fv2")?.ref).toBe(
      "release/v2",
    );
  });

  test("map states", () => {
    expect(pullState({ state: "closed", merged: true })).toBe("merged");
    expect(pullState({ state: "closed" })).toBe("closed");
    expect(pullState({ state: "open", draft: true })).toBe("draft");
    expect(releaseState({ prerelease: true })).toBe("prerelease");
    expect(releaseState({})).toBe("released");
  });

  test("verify webhook signatures", () => {
    const body = '{"a":1}';
    const sig = `sha256=${createHmac("sha256", "s3cret").update(body).digest("hex")}`;
    expect(verifyGithubSignature("s3cret", body, sig)).toBe(true);
    expect(verifyGithubSignature("other", body, sig)).toBe(false);
    expect(verifyGithubSignature("s3cret", body, "sha256=00")).toBe(false);
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff link github work, ship, and collect validation",
  () =>
    withDatabase(
      staffSession +
        `
    import { createHmac } from "node:crypto";
    const calls = [];
    let down = false;
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), auth: init?.headers?.Authorization ?? null });
      if (down) throw new Error("offline");
      if (String(url).endsWith("/pulls/7")) {
        return Response.json({ title: "Add dark mode", state: "closed", merged: true });
      }
      if (String(url).includes("/releases/tags/")) {
        return Response.json({ name: "Version 2", tag_name: "v2.0.0" });
      }
      return new Response("{}", { status: 404 });
    };
    const board = await db.query("SELECT id FROM boards ORDER BY id LIMIT 1").get();
    const post = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Dark mode', 'Guest') RETURNING id").get(board.id);
    const base = "/api/posts/" + post.id;

    const bad = await app.request(base + "/github", { method: "POST", headers, body: JSON.stringify({ url: "https://example.com/x" }) });
    assert.equal(bad.status, 400);
    const pr = await app.request(base + "/github", { method: "POST", headers, body: JSON.stringify({ url: "https://github.com/Acme/App/pull/7" }) });
    assert.equal(pr.status, 201, await pr.clone().text());
    const prLink = await pr.json();
    assert.equal(prLink.title, "Add dark mode");
    assert.equal(prLink.state, "merged");
    assert.equal(prLink.public, false);
    assert.equal(calls[0].auth, null);
    assert.equal((await app.request(base + "/github", { method: "POST", headers, body: JSON.stringify({ url: "https://github.com/acme/app/pull/7" }) })).status, 409);

    down = true;
    const rel = await app.request(base + "/github", { method: "POST", headers, body: JSON.stringify({ url: "https://github.com/acme/app/releases/tag/v2.0.0", public: true }) });
    assert.equal(rel.status, 201);
    const relLink = await rel.json();
    assert.equal(relLink.title, "acme/app v2.0.0");
    assert.equal(relLink.error, "GitHub did not respond.");
    const page = await (await app.request(base + "/github", { headers })).json();
    assert.equal(page.links.length, 2);
    assert.equal(page.shippable, true);

    const guest = await (await app.request(base + "/github")).json();
    assert.equal(guest.links.length, 1);
    assert.equal(guest.links[0].error, null);
    assert.equal(guest.validation.tally, null);

    const setToken = await app.request("/api/github/settings", { method: "PATCH", headers, body: JSON.stringify({ token: "ghp_test" }) });
    assert.deepEqual(await setToken.json(), { tokenSet: true, webhookSecretSet: false });
    const stored = await db.query("SELECT github_token_cipher FROM workspace WHERE id = 1").get();
    assert.ok(stored.github_token_cipher && !stored.github_token_cipher.includes("ghp_test"));
    down = false;
    const refreshed = await (await app.request(base + "/github/refresh", { method: "POST", headers })).json();
    const release = refreshed.find((link) => link.kind === "release");
    assert.equal(release.title, "Version 2");
    assert.equal(release.state, "released");
    assert.equal(calls.at(-1).auth, "Bearer ghp_test");

    const voterHeaders = { "Content-Type": "application/json", "X-Visitor-Id": "voter_abcdefghijklmnop" };
    const early = await app.request(base + "/validation", { method: "PUT", headers: voterHeaders, body: JSON.stringify({ answer: "yes" }) });
    assert.equal(early.status, 400);
    await app.request(base + "/vote", { method: "POST", headers: voterHeaders });
    const ship = await app.request(base, { method: "PATCH", headers, body: JSON.stringify({ status: "complete" }) });
    assert.equal(ship.status, 200);
    const stranger = await app.request(base + "/validation", { method: "PUT", headers: { "Content-Type": "application/json", "X-Visitor-Id": "stranger_abcdefghijk" }, body: JSON.stringify({ answer: "yes" }) });
    assert.equal(stranger.status, 403);
    const view = await (await app.request(base + "/github", { headers: voterHeaders })).json();
    assert.equal(view.validation.canAnswer, true, JSON.stringify(view));
    const answer = await app.request(base + "/validation", { method: "PUT", headers: voterHeaders, body: JSON.stringify({ answer: "partly", comment: "Needs a toggle" }) });
    assert.equal(answer.status, 200);
    const again = await app.request(base + "/validation", { method: "PUT", headers: voterHeaders, body: JSON.stringify({ answer: "not_yet" }) });
    assert.equal(again.status, 200);
    const staffView = await (await app.request(base + "/github", { headers })).json();
    assert.deepEqual(staffView.validation.tally, { yes: 0, partly: 0, not_yet: 1 });
    assert.equal(staffView.validation.responses.length, 1);
    const beforeFollow = await app.request(base + "/validation", { method: "PUT", headers, body: JSON.stringify({ answer: "yes" }) });
    assert.equal(beforeFollow.status, 403);
    assert.equal((await app.request(base + "/follow", { method: "POST", headers })).status < 300, true);
    const follower = await app.request(base + "/validation", { method: "PUT", headers, body: JSON.stringify({ answer: "yes" }) });
    assert.equal(follower.status, 200, await follower.clone().text());

    const secret = (await (await app.request("/api/github/webhook-secret", { method: "POST", headers })).json()).secret;
    const payload = JSON.stringify({ repository: { full_name: "Acme/App" }, release: { tag_name: "v2.0.0", name: "Version 2.0", prerelease: true } });
    const sign = (body, key) => "sha256=" + createHmac("sha256", key).update(body).digest("hex");
    const forged = await app.request("/api/github/webhook", { method: "POST", headers: { "X-GitHub-Event": "release", "X-Hub-Signature-256": sign(payload, "wrong") }, body: payload });
    assert.equal(forged.status, 401);
    const hook = await app.request("/api/github/webhook", { method: "POST", headers: { "X-GitHub-Event": "release", "X-Hub-Signature-256": sign(payload, secret) }, body: payload });
    assert.deepEqual(await hook.json(), { ok: true, updated: 1 });
    const after = await db.query("SELECT title, state FROM post_github_links WHERE kind = 'release'").get();
    assert.deepEqual(after, { title: "Version 2.0", state: "prerelease" });
  `,
    ),
);
