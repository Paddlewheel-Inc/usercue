import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { safeNext, signAppToken, verifyAppToken } from "./appToken";

const SECRET = "ucapp_test_secret_value";
const NOW = 1_800_000_000;
const options = { now: NOW, audience: "https://feedback.example.test" };

const claims = (extra: Record<string, unknown> = {}) => ({
  sub: "user-1",
  name: "Ada Lovelace",
  email: "Ada@Example.test",
  iat: NOW - 5,
  exp: NOW + 300,
  jti: "token-1",
  ...extra,
});

const reason = (token: unknown, secret = SECRET, opts = options) => {
  const result = verifyAppToken(token, secret, opts);
  return result.ok ? "ok" : result.reason;
};

function encode(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

test("a valid token is accepted and normalised", () => {
  const result = verifyAppToken(
    signAppToken(claims({ avatarUrl: "https://cdn.example.test/a.png" }), SECRET),
    SECRET,
    options,
  );
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.claims.email).toBe("ada@example.test");
  expect(result.claims.avatarUrl).toBe("https://cdn.example.test/a.png");
  expect(result.claims.sub).toBe("user-1");
});

test("signatures, algorithms and shapes are checked strictly", () => {
  const good = signAppToken(claims(), SECRET);
  const [header, payload, signature] = good.split(".") as [string, string, string];
  expect(reason(good, "another-secret")).toBe("signature");
  const flipped = signature.slice(0, -2) + (signature.endsWith("AA") ? "BB" : "AA");
  expect(reason(`${header}.${payload}.${flipped}`)).toBe("signature");
  const otherPayload = encode(claims({ sub: "admin" }));
  expect(reason(`${header}.${otherPayload}.${signature}`)).toBe("signature");

  const none = encode({ alg: "none", typ: "JWT" });
  expect(reason(`${none}.${payload}.`)).toBe("malformed");
  const noneSigned = createHmac("sha256", SECRET).update(`${none}.${payload}`).digest("base64url");
  expect(reason(`${none}.${payload}.${noneSigned}`)).toBe("algorithm");
  expect(reason(signAppToken(claims(), SECRET, "HS512"))).toBe("algorithm");
  expect(reason(signAppToken(claims(), SECRET, "RS256"))).toBe("algorithm");
  expect(reason(signAppToken(claims(), SECRET, "hs256"))).toBe("algorithm");

  const extraHeader = encode({ alg: "HS256", jwk: { k: "x" } });
  const extraSigned = createHmac("sha256", SECRET)
    .update(`${extraHeader}.${payload}`)
    .digest("base64url");
  expect(reason(`${extraHeader}.${payload}.${extraSigned}`)).toBe("malformed");

  expect(reason("")).toBe("malformed");
  expect(reason(42)).toBe("malformed");
  expect(reason("a.b")).toBe("malformed");
  expect(reason(`${good}.extra`)).toBe("malformed");
  expect(reason(`${good}=`)).toBe("malformed");
  expect(reason("x".repeat(5000))).toBe("malformed");
  expect(reason(good, "")).toBe("not_configured");
});

test("times and lifetimes are enforced", () => {
  expect(reason(signAppToken(claims({ exp: NOW - 1 }), SECRET))).toBe("expired");
  expect(reason(signAppToken(claims({ exp: NOW }), SECRET))).toBe("expired");
  expect(reason(signAppToken(claims({ iat: NOW + 120, exp: NOW + 300 }), SECRET))).toBe(
    "not_yet_valid",
  );
  expect(reason(signAppToken(claims({ iat: NOW + 30, exp: NOW + 300 }), SECRET))).toBe("ok");
  expect(reason(signAppToken(claims({ iat: NOW - 10, exp: NOW + 600 }), SECRET))).toBe("lifetime");
  expect(reason(signAppToken(claims({ iat: NOW, exp: NOW + 600 }), SECRET))).toBe("ok");
  expect(reason(signAppToken(claims({ iat: NOW + 10, exp: NOW + 5 }), SECRET))).toBe("lifetime");
  expect(reason(signAppToken(claims({ iat: "now" }), SECRET))).toBe("claims");
  expect(reason(signAppToken(claims({ exp: 1.5 }), SECRET))).toBe("claims");
  expect(reason(signAppToken(claims({ nbf: NOW + 300 }), SECRET))).toBe("not_yet_valid");
});

test("every claim is validated", () => {
  const check = (extra: Record<string, unknown>) => reason(signAppToken(claims(extra), SECRET));
  expect(check({ sub: undefined })).toBe("claims");
  expect(check({ sub: "" })).toBe("claims");
  expect(check({ sub: 12 })).toBe("claims");
  expect(check({ sub: "x".repeat(201) })).toBe("claims");
  expect(check({ sub: "a\u0000b" })).toBe("claims");
  expect(check({ name: undefined })).toBe("claims");
  expect(check({ name: "   " })).toBe("claims");
  expect(check({ name: "n".repeat(101) })).toBe("claims");
  expect(check({ jti: undefined })).toBe("claims");
  expect(check({ jti: "j".repeat(201) })).toBe("claims");
  expect(check({ iat: undefined })).toBe("claims");
  expect(check({ exp: undefined })).toBe("claims");
  expect(check({ email: "not-an-email" })).toBe("claims");
  expect(check({ email: 5 })).toBe("claims");
  expect(check({ email: `${"a".repeat(250)}@x.io` })).toBe("claims");
  expect(check({ email: undefined })).toBe("ok");
  expect(check({ avatarUrl: "http://cdn.example.test/a.png" })).toBe("claims");
  expect(check({ avatarUrl: "javascript:alert(1)" })).toBe("claims");
  expect(check({ avatarUrl: "https://user:pass@cdn.example.test/a.png" })).toBe("claims");
  expect(check({ aud: "https://feedback.example.test/" })).toBe("ok");
  expect(check({ aud: "https://other.example.test" })).toBe("audience");
  expect(check({ aud: ["https://feedback.example.test"] })).toBe("audience");
});

test("redirect targets must stay on this site", () => {
  expect(safeNext(undefined)).toBe("/");
  expect(safeNext("")).toBe("/");
  expect(safeNext("/board/ideas?sort=top#post")).toBe("/board/ideas?sort=top#post");
  expect(safeNext("//evil.test")).toBeNull();
  expect(safeNext("/\\evil.test")).toBeNull();
  expect(safeNext("\\\\evil.test")).toBeNull();
  expect(safeNext("https://evil.test")).toBeNull();
  expect(safeNext("javascript:alert(1)")).toBeNull();
  expect(safeNext("board")).toBeNull();
  expect(safeNext("/\tevil")).toBeNull();
  expect(safeNext("/sso?token=x")).toBeNull();
  expect(safeNext(`/${"a".repeat(600)}`)).toBeNull();
});
