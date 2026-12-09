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
