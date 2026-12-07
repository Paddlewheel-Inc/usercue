import { expect, test } from "bun:test";
import { base32Decode, base32Encode, hotp, matchTotp, otpauthUri, totpCode } from "./totp";

const rfcSecret = new TextEncoder().encode("12345678901234567890");
const rfcBase32 = base32Encode(rfcSecret);

test("base32 round trips", () => {
  expect(rfcBase32).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  expect([...base32Decode(rfcBase32.toLowerCase())]).toEqual([...rfcSecret]);
});

test("matches the RFC 6238 SHA-1 test vectors", async () => {
  const vectors: [number, string][] = [
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ];
  for (const [seconds, expected] of vectors) {
    expect(await hotp(rfcSecret, Math.floor(seconds / 30), 8)).toBe(expected);
  }
  expect(await totpCode(rfcBase32, 59_000)).toBe("287082");
});

test("accepts one step of drift and refuses reused steps", async () => {
  const now = 1_700_000_000_000;
  const previous = await totpCode(rfcBase32, now - 30_000);
  const next = await totpCode(rfcBase32, now + 30_000);
  const far = await totpCode(rfcBase32, now + 90_000);
  const step = Math.floor(now / 30_000);
  expect(await matchTotp(rfcBase32, previous, 0, now)).toBe(step - 1);
  expect(await matchTotp(rfcBase32, next, 0, now)).toBe(step + 1);
  expect(await matchTotp(rfcBase32, far, 0, now)).toBeNull();
  expect(await matchTotp(rfcBase32, previous, step - 1, now)).toBeNull();
  expect(await matchTotp(rfcBase32, "12345", 0, now)).toBeNull();
});

test("builds an otpauth link", () => {
  expect(otpauthUri("Acme", "a@b.co", "ABC")).toBe(
    "otpauth://totp/Acme%3Aa%40b.co?secret=ABC&issuer=Acme&algorithm=SHA1&digits=6&period=30",
  );
});
