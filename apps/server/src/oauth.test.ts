import { expect, test } from "bun:test";
import { exchangeCode } from "./oauth";

test("provider email matching requires verification", async () => {
  const original = globalThis.fetch;
  let profile: Record<string, unknown> = {};
  const emails = [{ email: "chosen@example.test", primary: true, verified: true }];
  globalThis.fetch = (async (url) =>
    Response.json(
      String(url).includes("token")
        ? { access_token: "fixture" }
        : String(url).endsWith("/emails")
          ? emails
          : profile,
    )) as typeof fetch;
  try {
    const identity = (provider: Parameters<typeof exchangeCode>[0]) =>
      exchangeCode(provider, "test", "https://workspace.test/callback", "client", "secret");
    profile = { id: 12, email: "display@example.test" };
    expect((await identity("github")).email).toBe("chosen@example.test");
    expect((await identity("discord")).email).toBeNull();
    profile.verified = true;
    expect((await identity("discord")).email).toBe("display@example.test");
    profile = { sub: "account-id", email: "reader@example.test", email_verified: true };
    expect((await identity("google")).email).toBeNull();
    profile.hd = "example.test";
    expect((await identity("google")).email).toBe("reader@example.test");
    expect((await identity("azure")).email).toBeNull();
    expect((await identity("azure")).subject).toBe("account-id");
  } finally {
    globalThis.fetch = original;
  }
});
