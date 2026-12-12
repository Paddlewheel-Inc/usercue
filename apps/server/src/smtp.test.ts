import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("an SMTP send is cancelled at its deadline", () =>
  withDatabase(`
    import { createServer } from "node:net";
    import { env } from "./apps/server/src/env";
    import { sendSmtpEmail } from "./apps/server/src/smtp";
    const closed = Promise.withResolvers();
    const server = createServer((socket) => {
      socket.on("error", () => {});
      socket.on("close", closed.resolve);
      socket.write("220 fixture ESMTP\\r\\n");
      socket.once("data", () => {
        const drip = setInterval(() => socket.write("250-WAIT\\r\\n"), 20);
        socket.on("close", () => clearInterval(drip));
      });
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    env.smtpHost = "127.0.0.1"; env.smtpPort = server.address().port; env.smtpFrom = "staff@example.test";
    const timeout = AbortSignal.timeout;
    AbortSignal.timeout = () => timeout.call(AbortSignal, 200);
    const result = await sendSmtpEmail({ to: "reader@example.test", subject: "Hi", html: "<p>Hi</p>" });
    assert.deepEqual(result, { sent: false, error: "The mail server took too long to respond" });
    await closed.promise;
    server.close();
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "SMTP_PASS stays with the server and username it was set for",
  () =>
    withDatabase(`
    import { env } from "./apps/server/src/env";
    import { smtpCredentials } from "./apps/server/src/smtp";
    import { saveWorkspace } from "./apps/server/src/workspace";
    Object.assign(env, { smtpHost: "mail.example.test", smtpUser: "app", smtpPass: "env-secret",
      smtpFrom: "UserCue <noreply@example.test>" });
    const pass = async () => (await smtpCredentials())?.pass;
    assert.equal(await pass(), "env-secret");
    await saveWorkspace({ smtpHost: "MAIL.example.test", smtpUser: "app",
      smtpFrom: "UserCue <noreply@example.test>", smtpEnabled: true });
    assert.equal(await pass(), "env-secret", "same server and username");
    await saveWorkspace({ smtpHost: "other.example.test" });
    assert.equal(await pass(), "", "other server");
    await saveWorkspace({ smtpHost: "mail.example.test", smtpUser: "someone-else" });
    assert.equal(await pass(), "", "other username");
    await saveWorkspace({ smtpUser: "app", smtpPass: "saved-secret" });
    assert.equal(await pass(), "saved-secret");
    await saveWorkspace({ smtpHost: "other.example.test" });
    assert.equal(await pass(), "", "saved password after a move");
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "one save moves sending between Postbound and SMTP and keeps the Postbound key",
  () =>
    withDatabase(`
    ${staffSession}
    import { encryptSecret } from "./apps/server/src/secret";
    await db.query("UPDATE workspace SET postbound_enabled = 1, postbound_from = 'UserCue <noreply@example.test>', postbound_key_cipher = ?").run(encryptSecret("pb_test"));
    const save = async (body) =>
      (await app.request("/api/settings", { method: "PATCH", headers, body: JSON.stringify(body) })).status;
    const email = async () => {
      const { postbound, smtp } = await (await app.request("/api/settings", { headers })).json();
      return { postbound: postbound.enabled, smtp: smtp.enabled, key: postbound.keyReady };
    };
    assert.equal(await save({ smtpHost: "smtp.sendgrid.net", smtpPort: 587, smtpUser: "apikey",
      smtpPass: "SG.test", smtpFrom: "UserCue <noreply@example.test>", smtpSecure: false,
      smtpEnabled: true, postboundEnabled: false }), 200);
    assert.deepEqual(await email(), { postbound: false, smtp: true, key: true });
    assert.equal(await save({ postboundFrom: "UserCue <noreply@example.test>", postboundEnabled: true,
      smtpEnabled: false }), 200);
    assert.deepEqual(await email(), { postbound: true, smtp: false, key: true });
  `),
);
