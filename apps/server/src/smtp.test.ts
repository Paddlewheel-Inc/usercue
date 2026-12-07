import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)("an SMTP send is cancelled at its deadline", () =>
  withDatabase(`
    import { createServer } from "node:net";
    import { env } from "./apps/server/src/env";
    import { sendSmtpEmail } from "./apps/server/src/smtp";
    const closed = Promise.withResolvers();
    // Greets, then keeps the socket busy without ever answering EHLO.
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
    // saving the form as Settings shows it, from the environment, keeps the password
    await saveWorkspace({ smtpHost: "MAIL.example.test", smtpUser: "app",
      smtpFrom: "UserCue <noreply@example.test>", smtpEnabled: true });
    assert.equal(await pass(), "env-secret", "same server and username");
    // another server or username doesn't get it
    await saveWorkspace({ smtpHost: "other.example.test" });
    assert.equal(await pass(), "", "other server");
    await saveWorkspace({ smtpHost: "mail.example.test", smtpUser: "someone-else" });
    assert.equal(await pass(), "", "other username");
    // a password saved in Settings is used until the server changes
    await saveWorkspace({ smtpUser: "app", smtpPass: "saved-secret" });
    assert.equal(await pass(), "saved-secret");
    await saveWorkspace({ smtpHost: "other.example.test" });
    assert.equal(await pass(), "", "saved password after a move");
  `),
);
