import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { withDatabase } from "../test/database";
import { cleanBody, cleanSubject, parseSender } from "./mailparse";
import { signWebhook, verifyWebhookSignature } from "./signatures";
import { textToHtml } from "./text";

const secret = `whsec_${Buffer.from("test-secret").toString("base64")}`;

function sign(id: string, timestamp: string, body: string) {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  return createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
}

describe("verifyWebhookSignature", () => {
  const body = '{"type":"email.received"}';
  const now = 1_700_000_000;
  const timestamp = String(now);

  test("accepts a valid signature", () => {
    const signature = `v1,${sign("msg_1", timestamp, body)}`;
    expect(verifyWebhookSignature(secret, { id: "msg_1", timestamp, signature }, body, now)).toBe(
      true,
    );
  });

  test("accepts when any listed signature matches", () => {
    const signature = `v1,invalid v1,${sign("msg_1", timestamp, body)}`;
    expect(verifyWebhookSignature(secret, { id: "msg_1", timestamp, signature }, body, now)).toBe(
      true,
    );
  });

  test("rejects a tampered body", () => {
    const signature = `v1,${sign("msg_1", timestamp, body)}`;
    expect(verifyWebhookSignature(secret, { id: "msg_1", timestamp, signature }, "{}", now)).toBe(
      false,
    );
  });

  test("rejects stale timestamps", () => {
    const signature = `v1,${sign("msg_1", timestamp, body)}`;
    expect(
      verifyWebhookSignature(secret, { id: "msg_1", timestamp, signature }, body, now + 3600),
    ).toBe(false);
  });
});

describe("signWebhook", () => {
  test("is deterministic and depends on the timestamp", () => {
    expect(signWebhook("s", "1", "{}")).toBe(signWebhook("s", "1", "{}"));
    expect(signWebhook("s", "1", "{}")).not.toBe(signWebhook("s", "2", "{}"));
  });
});

describe("parseSender", () => {
  test("reads a display name and address", () => {
    expect(parseSender('"Ada Lovelace" <Ada@Example.com>')).toEqual({
      name: "Ada Lovelace",
      email: "ada@example.com",
    });
  });

  test("falls back to the local part", () => {
    expect(parseSender("ada@example.com")).toEqual({ name: "ada", email: "ada@example.com" });
  });

  test("rejects garbage", () => {
    expect(parseSender("not an email")).toBeNull();
  });

  test("reads quoted and unnamed senders", () => {
    expect(parseSender(" <ada@example.com> ")).toEqual({ name: "ada", email: "ada@example.com" });
    expect(parseSender('"Lovelace, Ada" <ada@example.com>')?.name).toBe("Lovelace, Ada");
    expect(parseSender('"a" <b> c <d@example.com>')).toBeNull();
    expect(parseSender("a@b@example.com")).toBeNull();
  });

  test("reads a long malformed sender quickly", () => {
    const raw = `${" ".repeat(900)}<a b@example.com>`;
    const started = performance.now();
    for (let i = 0; i < 20; i++) expect(parseSender(raw)).toBeNull();
    expect(performance.now() - started).toBeLessThan(200);
  });

  test("refuses a very long sender", () => {
    expect(parseSender(`${"a".repeat(1000)} <ada@example.com>`)).toBeNull();
  });
});

describe("cleanSubject", () => {
  test("removes reply and forward prefixes", () => {
    expect(cleanSubject("Re: FWD: Add dark mode")).toBe("Add dark mode");
  });

  test("uses a fallback for empty subjects", () => {
    expect(cleanSubject("  ")).toBe("Email feedback");
  });
});

describe("cleanBody", () => {
  test("drops quoted replies and collapses blank lines", () => {
    expect(cleanBody("Hello\n> quoted\n\n\n\nThanks")).toBe("Hello\n\nThanks");
  });
});

describe("textToHtml", () => {
  test("escapes markup and keeps paragraphs", () => {
    expect(textToHtml("a <b>\nc\n\nd")).toBe("<p>a &lt;b&gt;<br>c</p><p>d</p>");
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL)("very large emails are cut before they are read", () =>
  withDatabase(`
    import { ingest } from "./apps/server/src/inbound";
    await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') ON CONFLICT DO NOTHING").run();
    const result = await ingest({
      from: "ada@example.test",
      to: ["ideas@example.test"],
      subject: "Large",
      html: "<p>Start</p>" + "<b></b>".repeat(80000) + "<p>Tail</p>",
    });
    assert.equal(result.ok, true, result.message);
    const post = await db.query("SELECT body FROM posts WHERE title = 'Large'").get();
    assert.match(post.body, /Start/);
    assert.doesNotMatch(post.body, /Tail/);
  `),
);
