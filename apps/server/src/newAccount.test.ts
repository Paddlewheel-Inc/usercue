import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const database = !process.env.TEST_DATABASE_URL;

test.skipIf(database)("only a sign-in that makes a new account is flagged as joined", () =>
  withDatabase(`
    ${staffSession}
    const { env } = await import("./apps/server/src/env");
    env.production = true;
    env.publicUrl = "";
    env.publicDomain = "feedback.example.test";
    const configured = await app.request("/api/auth/providers/github", {
      method: "PUT",
      headers,
      body: JSON.stringify({ clientId: "fixture", secret: crypto.randomUUID(), enabled: true }),
    });
    assert.equal(configured.status, 200);
    const signIn = async (subject, email, next = "") => {
      globalThis.fetch = async (url) => Response.json(
        String(url).includes("token") ? { access_token: "x" }
          : String(url).endsWith("/emails") ? (email ? [{ email, primary: true, verified: true }] : [])
          : { id: Number(subject), name: "Someone", login: "someone" });
      const start = await app.request("/api/auth/oauth/github" + next);
      const cookie = start.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
      const state = new URL(start.headers.get("Location")).searchParams.get("state");
      const done = await app.request("/api/auth/oauth/github/callback?code=abc&state=" + state, { headers: { Cookie: cookie } });
      assert.equal(done.status, 302);
      return done.headers.get("Location");
    };
    const people = async () => (await db.query("SELECT COUNT(*)::int AS n FROM users WHERE kind = 'person'").get()).n;

    const before = await people();
    assert.equal(await signIn("101", null), "/?joined=github");
    assert.equal(await people(), before + 1);
    assert.equal(await signIn("101", null), "/");

    await db.query("INSERT INTO users (email, name) VALUES ('robin@example.test', 'Robin')").run();
    const withRobin = await people();
    assert.equal(await signIn("202", "robin@example.test"), "/");
    assert.equal(await people(), withRobin);

    assert.equal(await signIn("303", null, "?next=changelog"), "/changelog?subscribe=1");
  `),
);
