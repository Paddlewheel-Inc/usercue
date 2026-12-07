import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "owners can send restored accounts a way to set a password",
  () =>
    withDatabase(
      staffSession +
        `
      import { env } from "./apps/server/src/env";
      const q = (text, ...args) => db.query(text).get(...args);
      const member = await q("INSERT INTO users (email, name, password_hash) VALUES ('member@example.test', 'Member', 'hash') RETURNING id");
      const linked = await q("INSERT INTO users (email, name) VALUES ('linked@example.test', 'Linked') RETURNING id");
      await q("INSERT INTO oauth_accounts (provider, subject, user_id) VALUES ('github', '42', ?)", linked.id);
      await q("INSERT INTO users (email, name, suspended) VALUES ('gone@example.test', 'Gone', 1)");
      await q("INSERT INTO users (email, name) VALUES (NULL, 'Guest')");
      const doc = await (await app.request("/api/backup", { headers })).text();
      const restored = await app.request("/api/backup/restore?replace=true", { method: "POST", headers: { Cookie: headers.Cookie }, body: doc });
      assert.equal(restored.status, 200, await restored.clone().text());

      const status = async () => (await (await app.request("/api/backup/status", { headers })).json()).passwords;
      assert.deepEqual(await status(), { pending: 1, emailed: 0, canEmail: false });
      assert.equal((await q("SELECT COUNT(*)::int AS n FROM oauth_accounts")).n, 1);

      const refused = await app.request("/api/backup/password-setup/email", { method: "POST", headers });
      assert.equal(refused.status, 400);
      const made = await app.request("/api/backup/password-setup/links", { method: "POST", headers });
      assert.equal(made.status, 200, await made.clone().text());
      const { links, expiresIn } = await made.json();
      assert.equal(expiresIn, 7 * 24 * 3600);
      assert.deepEqual(links.map((l) => l.email), ["member@example.test"]);
      const token = links[0].url.split("/").at(-1);
      const check = await app.request("/api/auth/password/reset/" + token);
      assert.equal(check.status, 200);

      const sent = [];
      globalThis.fetch = async (url, options) => {
        sent.push(JSON.parse(options.body));
        return Response.json({ id: "ok" });
      };
      env.postboundApiKey = "fixture"; env.postboundFrom = "staff@example.test";
      await db.exec("UPDATE workspace SET postbound_enabled = 1");
      await db.exec("UPDATE email_policy SET disabled_kinds = '[\\"invite\\"]'");
      assert.equal((await status()).canEmail, false);
      await db.exec("UPDATE email_policy SET disabled_kinds = '[]', hourly_limit = 1");
      await db.exec("INSERT INTO email_sends DEFAULT VALUES");
      const limited = await (await app.request("/api/backup/password-setup/email", { method: "POST", headers })).json();
      assert.equal(limited.sent, 0);
      assert.equal(limited.limited, 1);
      assert.equal(sent.length, 0);
      await db.exec("DELETE FROM email_sends; UPDATE email_policy SET hourly_limit = 0");
      const emailed = await (await app.request("/api/backup/password-setup/email", { method: "POST", headers })).json();
      assert.equal(emailed.sent, 1);
      assert.equal(emailed.emailed, 1);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].to, "member@example.test");
      assert.equal((await app.request("/api/auth/password/reset/" + token)).status, 404);

      const fresh = sent[0].html.match(/reset-password\\/([A-Za-z0-9_-]+)/)[1];
      const done = await app.request("/api/auth/password/reset/" + fresh, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "a new password" }) });
      assert.equal(done.status, 200);
      assert.deepEqual(await status(), { pending: 0, emailed: 0, canEmail: false });
    `,
    ),
);
