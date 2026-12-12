import { describe, expect, test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";
import { startFakeImap } from "../test/imapServer";
import { closeImap, openImap } from "./imap";
import { parseMessage } from "./mailparse";

const multipart = [
  "From: =?UTF-8?B?w4lsaXNl?= <elise@example.test>",
  "To: Feedback <feedback@example.com>, other@example.com",
  "Cc: ideas@example.com",
  "Subject: =?UTF-8?Q?Caf=C3=A9_mode?=",
  "Message-ID: <abc@example.test>",
  'Content-Type: multipart/alternative; boundary="b1"',
  "",
  "--b1",
  "Content-Type: text/plain; charset=utf-8",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Please add caf=C3=A9 mode.=",
  "",
  "Thanks",
  "--b1",
  "Content-Type: text/html; charset=utf-8",
  "Content-Transfer-Encoding: base64",
  "",
  Buffer.from("<p>Please add café mode.</p>").toString("base64"),
  "--b1--",
  "",
].join("\r\n");

describe("parseMessage", () => {
  test("reads headers, encoded words, and both text parts", async () => {
    const parsed = await parseMessage(Buffer.from(multipart, "utf8"));
    expect(parsed.from).toBe("Élise <elise@example.test>");
    expect(parsed.subject).toBe("Café mode");
    expect(parsed.messageId).toBe("abc@example.test");
    expect(parsed.to).toEqual([
      "Feedback <feedback@example.com>",
      "other@example.com",
      "ideas@example.com",
    ]);
    expect(parsed.text).toBe("Please add café mode.\nThanks");
    expect(parsed.html).toBe("<p>Please add café mode.</p>");
  });

  test("skips attachments and handles a plain message", async () => {
    const raw = [
      "From: a@example.test",
      "To: b@example.test",
      "Subject: Hi",
      'Content-Type: multipart/mixed; boundary="x"',
      "",
      "--x",
      'Content-Disposition: attachment; filename="a.txt"',
      "Content-Type: text/plain",
      "",
      "attached",
      "--x",
      "Content-Type: text/plain",
      "",
      "body",
      "--x--",
    ].join("\r\n");
    expect((await parseMessage(raw)).text).toBe("body");
    expect((await parseMessage("Subject: Plain\r\n\r\nJust text")).text).toBe("Just text");
  });
});

describe("openImap", () => {
  test("logs in with a literal password and marks messages seen", async () => {
    const server = await startFakeImap({
      user: "inbox@example.com",
      pass: 'pässword "quoted"',
      messages: [{ uid: 7, raw: multipart }],
    });
    const client = await openImap({
      host: "127.0.0.1",
      port: server.port,
      security: "none",
      user: "inbox@example.com",
      pass: 'pässword "quoted"',
    });
    try {
      const mailbox = await client.mailboxOpen("INBOX");
      expect(String(mailbox.uidValidity)).toBe("42");
      expect(await client.search({ seen: false }, { uid: true })).toEqual([7]);
      const message = await client.fetchOne(
        "7",
        { source: { start: 0, maxLength: 1024 * 1024 } },
        { uid: true },
      );
      expect(message && message.source?.toString("utf8")).toBe(multipart);
      expect(await client.messageFlagsAdd("7", ["\\Seen"], { uid: true })).toBe(true);
      expect(await client.search({ seen: false }, { uid: true })).toEqual([]);
    } finally {
      await closeImap(client);
      await server.close();
    }
    expect(server.commands.at(-1)).toBe("LOGOUT");
  });

  test("reports a refused sign-in", async () => {
    const server = await startFakeImap({ user: "a", pass: "b", messages: [] });
    try {
      await expect(
        openImap({ host: "127.0.0.1", port: server.port, security: "none", user: "a", pass: "c" }),
      ).rejects.toThrow("AUTHENTICATIONFAILED");
    } finally {
      await server.close();
    }
  });

  test("refuses unencrypted connections to other hosts", async () => {
    await expect(
      openImap({
        host: "imap.example.com",
        port: 143,
        security: "none",
        user: "a",
        pass: "b",
      }),
    ).rejects.toThrow("only allowed for a server on this machine");
  });

  test("requires STARTTLS when the server does not offer it", async () => {
    const server = await startFakeImap({ user: "a", pass: "b", messages: [] });
    try {
      await expect(
        openImap({
          host: "localhost",
          port: server.port,
          security: "starttls",
          user: "a",
          pass: "b",
        }),
      ).rejects.toThrow();
      expect(server.commands.some((command) => command.startsWith("LOGIN"))).toBe(false);
    } finally {
      await server.close();
    }
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the IMAP job turns unread mail into feedback once",
  () =>
    withDatabase(`
    ${staffSession}
    import { startFakeImap } from "./apps/server/test/imapServer";
    import { runImapPoll, pollMailbox } from "./apps/server/src/imapPoll";
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas'), ('bugs','Bugs')");
    const mail = (to, subject) => ["From: Ada <ada@example.test>", "To: " + to, "Subject: " + subject, "", "Hello there"].join("\\r\\n");
    const server = await startFakeImap({
      user: "inbox", pass: "secret",
      messages: [
        { uid: 1, raw: mail("bugs@example.com", "Crash on save") },
        { uid: 2, raw: mail("sales@example.com", "Buy now") },
        { uid: 3, raw: mail("ideas@example.com", "Dark mode") },
        { uid: 4, raw: mail("ideas@example.com", "Already read"), seen: true },
      ],
    });
    try {
      const save = (body) => app.request("/api/settings/email-in", { method: "PATCH", headers, body: JSON.stringify(body) });
      const remote = await save({ imap: { host: "imap.example.com", security: "none" } });
      assert.equal(remote.status, 400);
      const missing = await save({ imap: { enabled: true, host: "127.0.0.1" } });
      assert.equal(missing.status, 400);
      const saved = await save({
        allowedAddresses: ["bugs", "ideas"],
        imap: { enabled: true, host: "127.0.0.1", port: server.port, security: "none", user: "inbox", pass: "secret", folder: "INBOX", interval: 5 },
      });
      assert.equal(saved.status, 200);
      const snapshot = await saved.json();
      assert.equal(snapshot.imap.passConfigured, true);
      assert.equal(JSON.stringify(snapshot).includes("secret"), false);
      const stored = await db.query("SELECT imap_pass_cipher FROM inbound_settings").get();
      assert.ok(stored.imap_pass_cipher && !stored.imap_pass_cipher.includes("secret"));

      const tested = await app.request("/api/settings/email-in/imap/test", { method: "POST", headers, body: "{}" });
      assert.equal(tested.status, 200);
      assert.match((await tested.json()).message, /3 unread messages/);
      const wrong = await app.request("/api/settings/email-in/imap/test", { method: "POST", headers, body: JSON.stringify({ pass: "nope" }) });
      assert.equal(wrong.status, 400);
      assert.match((await wrong.json()).error, /AUTHENTICATIONFAILED/);

      await runImapPoll(new Date());
      const posts = await db.query("SELECT p.title, b.slug FROM posts p JOIN boards b ON b.id = p.board_id ORDER BY p.id").all();
      assert.deepEqual(posts, [{ title: "Crash on save", slug: "bugs" }, { title: "Dark mode", slug: "ideas" }]);
      assert.deepEqual(server.messages.map((m) => Boolean(m.seen)), [true, true, true, true]);
      const status = await (await app.request("/api/settings/email-in", { headers })).json();
      assert.equal(status.imap.last.ok, true);
      assert.match(status.imap.last.message, /3 new messages: 2 created, 1 ignored/);

      server.messages.push({ uid: 5, raw: mail("ideas@example.com", "Later") });
      await runImapPoll(new Date());
      assert.equal((await db.query("SELECT count(*)::int AS n FROM posts").get()).n, 2);
      await runImapPoll(new Date(Date.now() + 6 * 60 * 1000));
      assert.equal((await db.query("SELECT count(*)::int AS n FROM posts").get()).n, 3);

      server.messages[0].seen = false;
      await pollMailbox();
      assert.equal((await db.query("SELECT count(*)::int AS n FROM posts").get()).n, 3);
      assert.equal(server.messages[0].seen, true);

      await save({ imap: { pass: "changed" } });
      const failed = await pollMailbox();
      assert.equal(failed.ok, false);
      assert.match(failed.message, /AUTHENTICATIONFAILED/);
    } finally {
      await server.close();
    }
  `),
  30000,
);

const pollSetup = `
    ${staffSession}
    import { startFakeImap } from "./apps/server/test/imapServer";
    import { pollMailbox } from "./apps/server/src/imapPoll";
    await db.exec("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas')");
    const mail = (subject, extra = "") => ["From: Ada <ada@example.test>", "To: ideas@example.com", "Subject: " + subject + extra, "", "Hello"].join("\\r\\n");
    const titles = async () => (await db.query("SELECT title FROM posts ORDER BY id").all()).map((row) => row.title);
    const warnings = [];
    console.warn = (...args) => warnings.push(args.join(" "));
    const connect = async (server) => {
      const saved = await app.request("/api/settings/email-in", {
        method: "PATCH", headers,
        body: JSON.stringify({ imap: { enabled: true, host: "127.0.0.1", port: server.port, security: "none", user: "inbox", pass: "secret", folder: "INBOX", interval: 5 } }),
      });
      assert.equal(saved.status, 200);
    };
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a message that can't be read is skipped so later mail still arrives",
  () =>
    withDatabase(`
    ${pollSetup}
    const headers20k = Array.from({ length: 20000 }, (_, i) => "\\r\\nX-Filler-" + i + ": x").join("");
    const server = await startFakeImap({
      user: "inbox", pass: "secret",
      messages: [{ uid: 1, raw: mail("Broken", headers20k) }, { uid: 2, raw: mail("Dark mode") }],
    });
    try {
      await connect(server);
      const first = await pollMailbox();
      assert.equal(first.ok, true, first.message);
      assert.match(first.message, /2 new messages: 1 created, 0 ignored, 1 unreadable\\./);
      assert.deepEqual(await titles(), ["Dark mode"]);
      assert.deepEqual(server.messages.map((m) => Boolean(m.seen)), [true, true]);
      assert.equal(warnings.filter((line) => line.includes("could not be read")).length, 1);

      server.messages[0].seen = false;
      await pollMailbox();
      assert.deepEqual(await titles(), ["Dark mode"]);
      assert.equal(warnings.filter((line) => line.includes("could not be read")).length, 1);
    } finally {
      await server.close();
    }
  `),
  30000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a message that fails to import stays unread and is tried again on the next poll",
  () =>
    withDatabase(`
    ${pollSetup}
    await db.exec(\`
      CREATE FUNCTION refuse_first() RETURNS trigger AS $$
      BEGIN
        IF NEW.title = 'First' THEN RAISE EXCEPTION 'database went away'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql;
      CREATE TRIGGER refuse_first BEFORE INSERT ON posts FOR EACH ROW EXECUTE FUNCTION refuse_first();
    \`);
    const server = await startFakeImap({
      user: "inbox", pass: "secret",
      messages: [{ uid: 1, raw: mail("First") }, { uid: 2, raw: mail("Dark mode") }],
    });
    try {
      await connect(server);
      const first = await pollMailbox();
      assert.equal(first.ok, true, first.message);
      assert.match(first.message, /2 new messages: 1 created, 0 ignored, 1 left unread to try again\\./);
      assert.deepEqual(await titles(), ["Dark mode"]);
      assert.deepEqual(server.messages.map((m) => Boolean(m.seen)), [false, true]);
      assert.ok(warnings.some((line) => line.includes("database went away")), warnings.join("\\n"));

      await db.exec("DROP TRIGGER refuse_first ON posts");
      const second = await pollMailbox();
      assert.match(second.message, /1 new message: 1 created, 0 ignored\\./);
      assert.deepEqual(await titles(), ["Dark mode", "First"]);
      assert.deepEqual(server.messages.map((m) => Boolean(m.seen)), [true, true]);
    } finally {
      await server.close();
    }
  `),
  30000,
);
