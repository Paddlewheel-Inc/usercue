import { expect, test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";
import { exchangeCode } from "./oauth";

test("provider email matching requires verification", async () => {
  const original = globalThis.fetch;
  let profile: Record<string, unknown> = {};
  const emails = [{ email: "chosen@example.test", primary: true, verified: true }];
  globalThis.fetch = (async (url) =>
    Response.json(
      String(url).includes("token")
        ? { access_token: "fixture" }
        : String(url).endsWith("/emails")
          ? emails
          : profile,
    )) as typeof fetch;
  try {
    const identity = (provider: Parameters<typeof exchangeCode>[0]) =>
      exchangeCode(provider, "test", "https://workspace.test/callback", "client", "secret");
    profile = { id: 12, email: "display@example.test" };
    expect((await identity("github")).email).toBe("chosen@example.test");
    expect((await identity("discord")).email).toBeNull();
    profile.verified = true;
    expect((await identity("discord")).email).toBe("display@example.test");
    profile = { sub: "account-id", email: "reader@example.test", email_verified: true };
    expect((await identity("google")).email).toBeNull();
    profile.hd = "example.test";
    expect((await identity("google")).email).toBe("reader@example.test");
    expect((await identity("azure")).email).toBeNull();
    expect((await identity("azure")).subject).toBe("account-id");
  } finally {
    globalThis.fetch = original;
  }
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "only someone who can invite staff can open team sign-up through a provider",
  () =>
    withDatabase(
      staffSession +
        `
    const create = await app.request("/api/settings/api-keys", { method: "POST", headers,
      body: JSON.stringify({ name: "Settings only", permissions: ["dashboard", "manage_settings"], expiry: "never" }) });
    assert.equal(create.status, 201, await create.clone().text());
    const key = { Authorization: "Bearer " + (await create.json()).key, "Content-Type": "application/json" };
    const put = async (auth, body) => {
      const base = auth === headers ? "/api" : "/api/v1";
      const res = await app.request(base + "/auth/providers/github", { method: "PUT", headers: auth,
        body: JSON.stringify({ clientId: "company-app", ...body }) });
      return res.status;
    };
    // an owner sets up a provider with team sign-up, but leaves the provider off
    assert.equal(await put(headers, { secret: "first", enabled: false, allowSignup: true }), 200);
    // turning it on would let anyone it signs in become Staff
    assert.equal(await put(key, { enabled: true, allowSignup: true }), 403, "re-enable");
    assert.equal(await put(headers, { enabled: true, allowSignup: true }), 200);
    // a new secret for the same app is fine, another app could let other people in
    assert.equal(await put(key, { secret: "second", enabled: true, allowSignup: true }), 200, "rotate");
    assert.equal(await put(key, { clientId: "other-app", enabled: true, allowSignup: true }), 403, "other app");
    // closing sign-up is fine, opening it again is not, even on a provider that is off
    assert.equal(await put(key, { enabled: true, allowSignup: false }), 200, "close");
    assert.equal(await put(key, { enabled: true, allowSignup: true }), 403, "reopen");
    assert.equal(await put(key, { enabled: false, allowSignup: true }), 403, "set while off");
  `,
    ),
);
