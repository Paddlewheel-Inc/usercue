import { afterEach, describe, expect, test } from "bun:test";
import { CappedMap, solveChallenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import { CaptchaError, createAltchaChallenge, verifyAltcha, verifyCaptcha } from "./captcha";

const SECRET = "test-secret";
const TOKEN = "test-token";
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubFetch(body: unknown, status = 200) {
  let seen: { url: string; body: URLSearchParams } | null = null;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seen = {
      url: String(url),
      body: new URLSearchParams(String(init?.body ?? "")),
    };
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
  return () => seen;
}

describe("verifyCaptcha", () => {
  test("posts the token and secret to Google and accepts success", async () => {
    const seen = stubFetch({ success: true });
    await verifyCaptcha({ secret: SECRET, token: TOKEN, remoteIp: "203.0.113.5" });
    expect(seen()?.url).toBe("https://www.google.com/recaptcha/api/siteverify");
    expect(seen()?.body.get("secret")).toBe(SECRET);
    expect(seen()?.body.get("response")).toBe(TOKEN);
    expect(seen()?.body.get("remoteip")).toBe("203.0.113.5");
  });

  test("rejects a failed check", async () => {
    stubFetch({ success: false, "error-codes": ["invalid-input-response"] });
    await expect(verifyCaptcha({ secret: SECRET, token: TOKEN })).rejects.toBeInstanceOf(
      CaptchaError,
    );
  });

  test("rejects a non-2xx response", async () => {
    stubFetch({}, 502);
    await expect(verifyCaptcha({ secret: SECRET, token: TOKEN })).rejects.toThrow(
      "Could not verify the captcha",
    );
  });

  test("rejects malformed JSON", async () => {
    globalThis.fetch = (async () =>
      new Response("not json", { status: 200 })) as unknown as typeof fetch;
    await expect(verifyCaptcha({ secret: SECRET, token: TOKEN })).rejects.toThrow(
      "Captcha check failed",
    );
  });

  test("rejects a network error", async () => {
    globalThis.fetch = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    await expect(verifyCaptcha({ secret: SECRET, token: TOKEN })).rejects.toThrow(
      "Could not verify the captcha",
    );
  });

  test("requires a token and a configured secret", async () => {
    await expect(verifyCaptcha({ secret: SECRET, token: undefined })).rejects.toThrow(
      "Complete the captcha",
    );
    await expect(verifyCaptcha({ secret: "", token: TOKEN })).rejects.toThrow("not configured");
  });

  test("accepts an injected fetcher", async () => {
    let called = false;
    const fetcher = (async () => {
      called = true;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }) as unknown as typeof fetch;
    await verifyCaptcha({ secret: SECRET, token: TOKEN, fetcher });
    expect(called).toBe(true);
    expect(globalThis.fetch).toBe(originalFetch);
  });

  test("verifies hCaptcha tokens against hCaptcha with the site key", async () => {
    const seen = stubFetch({ success: true });
    await verifyCaptcha({
      provider: "hcaptcha",
      secret: SECRET,
      siteKey: "site-key",
      token: TOKEN,
      remoteIp: "203.0.113.5",
    });
    expect(seen()?.url).toBe("https://api.hcaptcha.com/siteverify");
    expect(seen()?.body.get("secret")).toBe(SECRET);
    expect(seen()?.body.get("response")).toBe(TOKEN);
    expect(seen()?.body.get("sitekey")).toBe("site-key");
    expect(seen()?.body.get("remoteip")).toBe("203.0.113.5");
  });

  test("rejects a failed hCaptcha check", async () => {
    stubFetch({ success: false, "error-codes": ["invalid-or-already-seen-response"] });
    await expect(
      verifyCaptcha({ provider: "hcaptcha", secret: SECRET, token: TOKEN }),
    ).rejects.toBeInstanceOf(CaptchaError);
  });
});

async function solve() {
  const challenge = await createAltchaChallenge();
  const solution = await solveChallenge({ challenge, deriveKey });
  expect(solution).not.toBeNull();
  return {
    challenge,
    solution,
    token: Buffer.from(JSON.stringify({ challenge, solution })).toString("base64"),
  };
}

// Solving a real PBKDF2 challenge takes seconds, so the tests share one solution.
// Each test passes its own map of used challenges and copies anything it changes.
let solved: ReturnType<typeof solve> | undefined;

function solvedPayload() {
  solved ??= solve();
  return solved;
}

describe("verifyAltcha", () => {
  test("accepts a solved challenge once", async () => {
    const { token } = await solvedPayload();
    const used = new CappedMap({ maxSize: 10 });
    await verifyAltcha(token, used);
    await expect(verifyAltcha(token, used)).rejects.toBeInstanceOf(CaptchaError);
  });

  test("rejects a missing or malformed payload", async () => {
    await expect(verifyAltcha(undefined)).rejects.toThrow("Complete the captcha");
    await expect(verifyAltcha("not-a-payload")).rejects.toBeInstanceOf(CaptchaError);
    const junk = Buffer.from(JSON.stringify({ hello: "world" })).toString("base64");
    await expect(verifyAltcha(junk)).rejects.toBeInstanceOf(CaptchaError);
  });

  test("rejects a wrong solution", async () => {
    const { challenge, solution } = await solvedPayload();
    const forged = Buffer.from(
      JSON.stringify({
        challenge,
        solution: { ...solution, derivedKey: "00".repeat(32) },
      }),
    ).toString("base64");
    await expect(verifyAltcha(forged, new CappedMap({ maxSize: 10 }))).rejects.toBeInstanceOf(
      CaptchaError,
    );
  });

  test("rejects a tampered challenge", async () => {
    const { challenge, solution } = await solvedPayload();
    const forged = Buffer.from(
      JSON.stringify({
        challenge: { ...challenge, parameters: { ...challenge.parameters, keyPrefix: "00" } },
        solution,
      }),
    ).toString("base64");
    await expect(verifyAltcha(forged, new CappedMap({ maxSize: 10 }))).rejects.toBeInstanceOf(
      CaptchaError,
    );
  });

  test("rejects an expired challenge", async () => {
    const { challenge, solution } = await solvedPayload();
    const expired = {
      challenge: { ...challenge, parameters: { ...challenge.parameters, expiresAt: 1 } },
      solution,
    };
    const token = Buffer.from(JSON.stringify(expired)).toString("base64");
    await expect(verifyAltcha(token, new CappedMap({ maxSize: 10 }))).rejects.toBeInstanceOf(
      CaptchaError,
    );
  });
});
