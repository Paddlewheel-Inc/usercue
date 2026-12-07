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
