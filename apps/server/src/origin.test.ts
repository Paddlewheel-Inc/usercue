import { expect, test } from "bun:test";
import { Hono } from "hono";
import { staffSession, withDatabase } from "../test/database";
import { env } from "./env";
import { publicOrigin } from "./oauth";
import { emailOrigin } from "./origin";

test("sign-in and email links use the configured workspace origin in production", async () => {
  const originalUrl = env.publicUrl;
  const originalDomain = env.publicDomain;
  const originalProduction = env.production;
  const app = new Hono().get("/", (c) => c.json(emailOrigin(publicOrigin(c))));
  const request = async () => {
    const response = await app.request("http://localhost:3000/", {
      headers: { Origin: "https://reader.example", "X-Forwarded-Host": "proxy.example" },
    });
    return response.json();
  };

  try {
    env.publicUrl = "https://workspace.example/";
    env.publicDomain = "feedback.example";
    env.production = true;
    expect(await request()).toBe("https://workspace.example");
    env.publicUrl = "";
    expect(await request()).toBe("https://feedback.example");
    env.publicDomain = "feedback.example/path";
    expect(await request()).toBeNull();
    env.publicDomain = "";
    expect(await request()).toBeNull();
    env.production = false;
    expect(await request()).toBe("http://localhost:3000");
  } finally {
    env.publicUrl = originalUrl;
    env.publicDomain = originalDomain;
    env.production = originalProduction;
  }
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "connected sign-in and staff invitations share the deployment hostname",
  () =>
    withDatabase(`
      ${staffSession}
      const { env } = await import("./apps/server/src/env");
      env.production = true;
      env.publicUrl = "";
      env.publicDomain = "feedback.example.test";
      const provider = await app.request("/api/auth/providers/github", {
        method: "PUT", headers,
        body: JSON.stringify({ clientId: "fixture", secret: crypto.randomUUID(), enabled: true }),
      });
      assert.equal(provider.status, 200);
      const start = await app.request("/api/auth/oauth/github");
      assert.equal(start.status, 302);
      const callback = new URL(start.headers.get("Location")).searchParams.get("redirect_uri");
      assert.equal(callback, "https://feedback.example.test/api/auth/oauth/github/callback");

      const invite = (email) => app.request("/api/settings/invites", {
        method: "POST", headers, body: JSON.stringify({ email }),
      });
      const first = await invite("member@example.test");
      assert.equal(first.status, 200);
      assert.equal(new URL((await first.json()).url).origin, "https://feedback.example.test");
      env.publicDomain = "";
      assert.equal((await invite("second@example.test")).status, 503);
    `),
);
