import { describe, expect, test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";
import { startFakeImap } from "../test/imapServer";
import { ImapClient } from "./imap";
import { parseMessage } from "./mime";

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
  test("reads headers, encoded words, and both text parts", () => {
    const parsed = parseMessage(Buffer.from(multipart, "utf8"));
    expect(parsed.from).toBe("Élise <elise@example.test>");
    expect(parsed.subject).toBe("Café mode");
    expect(parsed.messageId).toBe("abc@example.test");
    expect(parsed.to).toEqual([
      "Feedback <feedback@example.com>",
      "other@example.com",
      "ideas@example.com",
    ]);
    expect(parsed.text).toBe("Please add café mode.\r\nThanks");
    expect(parsed.html).toBe("<p>Please add café mode.</p>");
  });

  test("skips attachments and handles a plain message", () => {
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
    expect(parseMessage(raw).text).toBe("body");
    expect(parseMessage("Subject: Plain\r\n\r\nJust text").text).toBe("Just text");
  });
});

describe("ImapClient", () => {
  test("logs in with a literal password and marks messages seen", async () => {
    const server = await startFakeImap({
      user: "inbox@example.com",
      pass: 'pässword "quoted"',
      messages: [{ uid: 7, raw: multipart }],
    });
    const client = new ImapClient({
      host: "127.0.0.1",
      port: server.port,
      security: "none",
      user: "inbox@example.com",
      pass: 'pässword "quoted"',
    });
    try {
      await client.connect();
      expect(await client.select("INBOX")).toEqual({ uidValidity: "42" });
      expect(await client.searchUnseen()).toEqual([7]);
      const raw = await client.fetchMessage(7, 1024 * 1024);
      expect(raw?.toString("utf8")).toBe(multipart);
      await client.markSeen(7);
      expect(await client.searchUnseen()).toEqual([]);
    } finally {
      await client.close();
      await server.close();
    }
  });

  test("refuses unencrypted connections to other hosts", async () => {
    const client = new ImapClient({
      host: "imap.example.com",
      port: 143,
      security: "none",
      user: "a",
      pass: "b",
    });
    await expect(client.connect()).rejects.toThrow("only allowed for a server on this machine");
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
