import { describe, expect, test } from "bun:test";
import { signWebhook } from "../../../apps/server/src/signatures";
import { verifyWebhook } from "./webhooks.js";

const secret = `whsec_${btoa("test-secret-for-webhooks")}`;
const body = JSON.stringify({
  id: "6f1c0b7e",
  event: "post.status_changed",
  createdAt: "2026-11-09T18:20:00.000Z",
  data: { id: 12, title: "Café ✓ dark mode", status: "planned" },
});
const now = 1_765_000_000;
const timestamp = String(now);

function delivery(payload = body, at = timestamp, key = secret) {
  return {
    "X-UserCue-Event": "post.status_changed",
    "X-UserCue-Timestamp": at,
    "X-UserCue-Signature": `sha256=${signWebhook(key, at, payload)}`,
  };
}

describe("verifyWebhook", () => {
  test("accepts a delivery signed the way the server signs it", async () => {
    expect(await verifyWebhook(secret, delivery(), body, { now })).toBe(true);
  });

  test("reads fetch Headers and lower-case Node headers", async () => {
    const signed = delivery();
    expect(await verifyWebhook(secret, new Headers(signed), body, { now })).toBe(true);
    const lower = Object.fromEntries(
      Object.entries(signed).map(([key, value]) => [key.toLowerCase(), value]),
    );
    expect(await verifyWebhook(secret, lower, body, { now })).toBe(true);
  });

  test("accepts the raw body as bytes", async () => {
    const bytes = new TextEncoder().encode(body);
    expect(await verifyWebhook(secret, delivery(), bytes, { now })).toBe(true);
    expect(await verifyWebhook(secret, delivery(), bytes.buffer, { now })).toBe(true);
  });

  test("rejects a tampered body", async () => {
    const tampered = body.replace('"planned"', '"complete"');
    expect(await verifyWebhook(secret, delivery(), tampered, { now })).toBe(false);
    expect(await verifyWebhook(secret, delivery(), `${body} `, { now })).toBe(false);
  });

  test("rejects the wrong secret", async () => {
    expect(await verifyWebhook("whsec_other", delivery(), body, { now })).toBe(false);
    expect(await verifyWebhook("", delivery(), body, { now })).toBe(false);
  });

  test("rejects a changed timestamp", async () => {
    const signed = delivery();
    const moved = { ...signed, "X-UserCue-Timestamp": String(now + 1) };
    expect(await verifyWebhook(secret, moved, body, { now })).toBe(false);
  });

  test("allows five minutes of clock difference", async () => {
    expect(await verifyWebhook(secret, delivery(), body, { now: now + 300 })).toBe(true);
    expect(await verifyWebhook(secret, delivery(), body, { now: now - 300 })).toBe(true);
    expect(await verifyWebhook(secret, delivery(), body, { now: now + 301 })).toBe(false);
    expect(
      await verifyWebhook(secret, delivery(), body, { now: now + 600, toleranceSeconds: 600 }),
    ).toBe(true);
  });

  test("uses the current time by default", async () => {
    const at = String(Math.floor(Date.now() / 1000));
    expect(await verifyWebhook(secret, delivery(body, at), body)).toBe(true);
    expect(await verifyWebhook(secret, delivery(), body)).toBe(false);
  });

  test("rejects missing or malformed headers", async () => {
    const signed = delivery();
    const hex = signed["X-UserCue-Signature"].slice("sha256=".length);
    const cases: Record<string, string>[] = [
      {},
      { "X-UserCue-Signature": signed["X-UserCue-Signature"] },
      { "X-UserCue-Timestamp": timestamp },
      { ...signed, "X-UserCue-Signature": hex },
      { ...signed, "X-UserCue-Signature": `sha1=${hex}` },
      { ...signed, "X-UserCue-Signature": `sha256=${hex.slice(2)}` },
      { ...signed, "X-UserCue-Timestamp": `${timestamp}.5` },
    ];
    for (const headers of cases) {
      expect(await verifyWebhook(secret, headers, body, { now })).toBe(false);
    }
  });
});
