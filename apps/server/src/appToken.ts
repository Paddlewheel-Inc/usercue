import { createHmac, timingSafeEqual } from "node:crypto";

export const MAX_TOKEN_LENGTH = 4096;
export const MAX_LIFETIME = 10 * 60;
export const CLOCK_SKEW = 60;
export const LIMITS = { sub: 200, jti: 200, name: 100, email: 254, avatarUrl: 500 } as const;

export interface AppClaims {
  sub: string;
  jti: string;
  name: string;
  email: string | null;
  avatarUrl: string | null;
  iat: number;
  exp: number;
}

export type AppTokenResult = { ok: true; claims: AppClaims } | { ok: false; reason: string };

const SEGMENT = /^[A-Za-z0-9_-]+$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const HEADER_KEYS = new Set(["alg", "typ", "kid"]);

function decodeJson(segment: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as unknown;
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max || CONTROL.test(trimmed)) return null;
  return trimmed;
}

function seconds(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function signatureMatches(signed: string, signature: string, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(signed).digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length) return false;
  if (given.toString("base64url") !== signature) return false;
  return timingSafeEqual(given, expected);
}

export function normalizeOrigin(value: string): string {
  return value.replace(/\/+$/, "").toLowerCase();
}

export function verifyAppToken(
  token: unknown,
  secret: string,
  options: { now: number; audience: string | null },
): AppTokenResult {
  const fail = (reason: string): AppTokenResult => ({ ok: false, reason });
  if (!secret) return fail("not_configured");
  if (typeof token !== "string" || !token || token.length > MAX_TOKEN_LENGTH) {
    return fail("malformed");
  }
  const parts = token.split(".");
  if (parts.length !== 3 || !parts.every((part) => SEGMENT.test(part))) return fail("malformed");
  const [rawHeader, rawPayload, signature] = parts as [string, string, string];

  const header = decodeJson(rawHeader);
  if (!header) return fail("malformed");
  if (header.alg !== "HS256") return fail("algorithm");
  if (header.typ !== undefined && header.typ !== "JWT") return fail("malformed");
  if (Object.keys(header).some((key) => !HEADER_KEYS.has(key))) return fail("malformed");

  if (!signatureMatches(`${rawHeader}.${rawPayload}`, signature, secret)) return fail("signature");

  const payload = decodeJson(rawPayload);
  if (!payload) return fail("malformed");

  const iat = seconds(payload.iat);
  const exp = seconds(payload.exp);
  if (iat === null || exp === null) return fail("claims");
  if (exp <= options.now) return fail("expired");
  if (iat > options.now + CLOCK_SKEW) return fail("not_yet_valid");
  if (exp <= iat || exp - iat > MAX_LIFETIME) return fail("lifetime");
  if (payload.nbf !== undefined) {
    const nbf = seconds(payload.nbf);
    if (nbf === null || nbf > options.now + CLOCK_SKEW) return fail("not_yet_valid");
  }

  if (payload.aud !== undefined) {
    if (typeof payload.aud !== "string" || !options.audience) return fail("audience");
    if (normalizeOrigin(payload.aud) !== normalizeOrigin(options.audience)) {
      return fail("audience");
    }
  }

  const sub = text(payload.sub, LIMITS.sub);
  const jti = text(payload.jti, LIMITS.jti);
  const name = text(payload.name, LIMITS.name);
  if (!sub || !jti || !name) return fail("claims");

  let email: string | null = null;
  if (payload.email !== undefined && payload.email !== null) {
    const value = text(payload.email, LIMITS.email)?.toLowerCase();
    if (!value || !EMAIL.test(value)) return fail("claims");
    email = value;
  }

  let avatarUrl: string | null = null;
  if (payload.avatarUrl !== undefined && payload.avatarUrl !== null && payload.avatarUrl !== "") {
    const value = text(payload.avatarUrl, LIMITS.avatarUrl);
    if (!value) return fail("claims");
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password) return fail("claims");
      avatarUrl = url.toString();
    } catch {
      return fail("claims");
    }
  }

  return { ok: true, claims: { sub, jti, name, email, avatarUrl, iat, exp } };
}

export function signAppToken(claims: Record<string, unknown>, secret: string, alg = "HS256") {
  const header = Buffer.from(JSON.stringify({ alg, typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

export function safeNext(raw: string | undefined | null): string | null {
  if (raw === undefined || raw === null || raw === "") return "/";
  if (raw.length > 500) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  if (raw.includes("\\") || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    const base = "http://next.invalid";
    const url = new URL(raw, base);
    if (url.origin !== base) return null;
    if (url.pathname === "/sso" || url.pathname.startsWith("/sso/")) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}
