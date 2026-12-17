import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const database = !process.env.TEST_DATABASE_URL;

const setup = `
  ${staffSession}
  const { env } = await import("./apps/server/src/env");
  env.production = true;
  env.publicUrl = "https://acme.usercue.test";
  env.siteUrl = "https://feedback.acme.test";
  const configured = await app.request("/api/auth/providers/github", {
    method: "PUT",
    headers,
    body: JSON.stringify({ clientId: "fixture", secret: crypto.randomUUID(), enabled: true }),
  });
  assert.equal(configured.status, 200);
  globalThis.fetch = async (url) => Response.json(
    String(url).includes("token") ? { access_token: "x" }
      : String(url).endsWith("/emails") ? []
      : { id: 4242, name: "Sam Site", login: "sam" });
  const start = async () => {
    const res = await app.request("/api/auth/oauth/github");
    const cookie = res.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    const authorize = new URL(res.headers.get("Location"));
    return { signInCookie: cookie, authorize, state: authorize.searchParams.get("state") };
  };
`;

test.skipIf(database)(
  "a callback without the sign-in cookie is sent on to the site address once",
  () =>
    withDatabase(`${setup}
    const { signInCookie, authorize, state } = await start();
    assert.equal(authorize.searchParams.get("redirect_uri"), "https://acme.usercue.test/api/auth/oauth/github/callback");

    const relayed = await app.request("/api/auth/oauth/github/callback?code=abc&state=" + state);
    assert.equal(relayed.status, 302);
    const target = new URL(relayed.headers.get("Location"));
    assert.equal(target.origin, "https://feedback.acme.test");
    assert.equal(target.pathname, "/api/auth/oauth/github/callback");
    assert.equal(target.searchParams.get("code"), "abc");
    assert.equal(target.searchParams.get("state"), state);
    assert.equal(target.searchParams.get("relayed"), "1");

    const signedIn = await app.request(target.pathname + target.search, { headers: { Cookie: signInCookie } });
    assert.equal(signedIn.status, 302);
    assert.doesNotMatch(signedIn.headers.get("Location"), /error=/);
    assert.ok(await db.query("SELECT 1 FROM oauth_accounts WHERE provider = 'github' AND subject = '4242'").get());

    const again = await app.request(target.pathname + target.search);
    assert.equal(again.headers.get("Location"), "/?error=" + encodeURIComponent("Sign-in expired. Try again."));
  `),
);

test.skipIf(database)("a callback with the sign-in cookie is finished where it lands", () =>
  withDatabase(`${setup}
    const { signInCookie, state } = await start();
    const res = await app.request("/api/auth/oauth/github/callback?code=abc&state=" + state, { headers: { Cookie: signInCookie } });
    assert.equal(res.status, 302);
    assert.doesNotMatch(res.headers.get("Location"), /feedback\\.acme\\.test|error=/);
  `),
);

test.skipIf(database)(
  "without a separate site address a missing cookie still fails as before",
  () =>
    withDatabase(`${setup}
    env.siteUrl = "";
    const { state } = await start();
    const res = await app.request("/api/auth/oauth/github/callback?code=abc&state=" + state);
    assert.equal(res.headers.get("Location"), "/?error=" + encodeURIComponent("Sign-in expired. Try again."));
    env.siteUrl = "https://acme.usercue.test";
    const same = await app.request("/api/auth/oauth/github/callback?code=abc&state=" + state);
    assert.equal(same.headers.get("Location"), "/?error=" + encodeURIComponent("Sign-in expired. Try again."));
  `),
);
