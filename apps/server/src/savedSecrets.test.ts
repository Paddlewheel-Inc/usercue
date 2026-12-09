import { test } from "bun:test";
import { withDatabase } from "../test/database";

const fixtures = `
  import { randomBytes } from "node:crypto";
  import { CIPHER_COLUMNS, rotateSecrets, UnreadableSecretsError } from "./apps/server/src/savedSecrets";
  import { currentKey, decryptWith, encryptSecret, encryptWith, keyFromText } from "./apps/server/src/secret";
  await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
  await db.query("UPDATE workspace SET smtp_pass_cipher = ?, slack_webhook_cipher = ? WHERE id = 1")
    .run(encryptSecret("smtp password"), encryptSecret("https://hooks.slack.test/a"));
  await db.query("INSERT INTO users (email, name, totp_secret_cipher) VALUES (?, ?, ?), (?, ?, ?)")
    .run("a@example.test", "A", encryptSecret("totp a"), "b@example.test", "B", encryptSecret("totp b"));
  await db.query("INSERT INTO webhooks (name, url_cipher, url_preview, secret_cipher) VALUES (?, ?, ?, ?)")
    .run("Hook", encryptSecret("https://example.test/hook"), "example.test", encryptSecret("signing"));
  await db.query("INSERT INTO oauth_providers (provider, client_id, secret_cipher, secret_hash, enabled) VALUES (?, ?, ?, ?, 1)")
    .run("google", "client", encryptSecret("google secret"), "hash");
  const snapshot = async () => [
    await db.query("SELECT smtp_pass_cipher AS a, slack_webhook_cipher AS b, github_token_cipher AS c FROM workspace").get(),
    await db.query("SELECT totp_secret_cipher AS a FROM users ORDER BY id").all(),
    await db.query("SELECT url_cipher AS a, secret_cipher AS b FROM webhooks").all(),
    await db.query("SELECT secret_cipher AS a FROM oauth_providers").all(),
  ];
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "every encrypted column in the schema is in the shared list",
  () =>
    withDatabase(`
    import { CIPHER_COLUMNS } from "./apps/server/src/savedSecrets";
    const rows = await db.query(
      "SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND column_name LIKE '%cipher'"
    ).all();
    assert.deepEqual(
      rows.map((row) => row.t + "." + row.c).sort(),
      CIPHER_COLUMNS.map((column) => column.table + "." + column.column).sort(),
    );
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "rotation re-encrypts every saved secret so the new key reads it",
  () =>
    withDatabase(
      fixtures +
        `
    const next = keyFromText("a brand new key");
    const groups = await rotateSecrets(currentKey(), next);
    assert.deepEqual(
      Object.fromEntries(groups.map((group) => [group.name, group.count])),
      { "SMTP password": 1, "Slack webhook": 1, "Google sign-in secret": 1, "Webhook URL": 1,
        "Webhook signing secret": 1, "Two-factor": 2 },
    );
    const workspace = await db.query("SELECT smtp_pass_cipher, slack_webhook_cipher FROM workspace").get();
    assert.equal(decryptWith(next, workspace.smtp_pass_cipher), "smtp password");
    assert.equal(decryptWith(next, workspace.slack_webhook_cipher), "https://hooks.slack.test/a");
    assert.throws(() => decryptWith(currentKey(), workspace.smtp_pass_cipher));
    const users = await db.query("SELECT totp_secret_cipher FROM users ORDER BY id").all();
    assert.deepEqual(users.map((row) => decryptWith(next, row.totp_secret_cipher)), ["totp a", "totp b"]);
    const hook = await db.query("SELECT url_cipher, secret_cipher FROM webhooks").get();
    assert.equal(decryptWith(next, hook.url_cipher), "https://example.test/hook");
    assert.equal(decryptWith(next, hook.secret_cipher), "signing");
    const provider = await db.query("SELECT secret_cipher FROM oauth_providers").get();
    assert.equal(decryptWith(next, provider.secret_cipher), "google secret");
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "rotation refuses and writes nothing when a saved secret can't be read",
  () =>
    withDatabase(
      fixtures +
        `
    await db.query("UPDATE workspace SET github_token_cipher = ?").run(encryptWith(randomBytes(32), "token"));
    const before = await snapshot();
    const error = await rotateSecrets(currentKey(), keyFromText("another key")).then(
      () => null,
      (caught) => caught,
    );
    assert.ok(error instanceof UnreadableSecretsError);
    assert.deepEqual(error.groups.map((group) => group.text), ["GitHub token"]);
    assert.deepEqual(await snapshot(), before);
  `,
    ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the rotate-key command checks the new key and prints the next step",
  () =>
    withDatabase(`
    import { decryptWith, encryptWith, keyFromText } from "./apps/server/src/secret";
    await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
    await db.query("UPDATE workspace SET ai_key_cipher = ? WHERE id = 1")
      .run(encryptWith(keyFromText("old key"), "ai key"));
    const run = async (next) => {
      const child = Bun.spawn([process.execPath, "apps/server/src/rotate-key.ts"], {
        env: { ...process.env, SECRET_KEY: "old key", NEW_SECRET_KEY: next },
        stdout: "pipe",
        stderr: "pipe",
      });
      const [out, err, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      return { out, err, code };
    };
    const missing = await run("");
    assert.equal(missing.code, 1);
    assert.match(missing.err, /NEW_SECRET_KEY/);
    const same = await run("old key");
    assert.equal(same.code, 1);
    assert.match(same.err, /same as the current key/);
    const done = await run("new key");
    assert.equal(done.code, 0, done.err);
    assert.match(done.out, /AI assist API key: 1/);
    assert.match(done.out, /set SECRET_KEY to the value of NEW_SECRET_KEY/);
    assert.match(done.out, /unsubscribe links/);
    const row = await db.query("SELECT ai_key_cipher FROM workspace").get();
    assert.equal(decryptWith(keyFromText("new key"), row.ai_key_cipher), "ai key");
  `),
);
