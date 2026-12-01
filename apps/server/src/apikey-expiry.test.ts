import { describe, expect, test } from "bun:test";
import { expiryFrom, isExpired } from "./apikey-expiry";

describe("api key expiry", () => {
  test("never expires leaves the key open ended", () => {
    expect(expiryFrom("never", 1_000)).toBeNull();
    expect(isExpired(null, 1_000)).toBe(false);
  });

  test("presets add their duration to the current time", () => {
    expect(expiryFrom("7d", 1_000)).toBe(1_000 + 7 * 86_400);
    expect(expiryFrom("30d", 1_000)).toBe(1_000 + 30 * 86_400);
    expect(expiryFrom("90d", 1_000)).toBe(1_000 + 90 * 86_400);
    expect(expiryFrom("1y", 1_000)).toBe(1_000 + 365 * 86_400);
  });

  test("a key is expired at and after its expiry time", () => {
    expect(isExpired(2_000, 1_999)).toBe(false);
    expect(isExpired(2_000, 2_000)).toBe(true);
    expect(isExpired(2_000, 3_000)).toBe(true);
  });
});
