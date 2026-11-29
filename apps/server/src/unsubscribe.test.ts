import { describe, expect, test } from "bun:test";
import { preferencesFooter } from "./mail";
import { parseUnsubscribeToken, unsubscribeLinks, unsubscribeToken } from "./unsubscribe";

describe("unsubscribe tokens", () => {
  test("round-trip the user and the kind of email", () => {
    expect(parseUnsubscribeToken(unsubscribeToken(42, "digest"))).toEqual({
      userId: 42,
      kind: "digest",
    });
    expect(parseUnsubscribeToken(unsubscribeToken(7, "updates"))).toEqual({
      userId: 7,
      kind: "updates",
    });
  });

  test("reject tampered or malformed tokens", () => {
    const token = unsubscribeToken(1, "updates");
    expect(parseUnsubscribeToken(token.replace(":1:", ":2:"))).toBeNull();
    expect(parseUnsubscribeToken(token.replace("updates", "digest"))).toBeNull();
    expect(parseUnsubscribeToken(`${token}x`)).toBeNull();
    expect(parseUnsubscribeToken("nope")).toBeNull();
    expect(parseUnsubscribeToken("")).toBeNull();
  });

  test("links point at the page and the one-click endpoint", () => {
    const links = unsubscribeLinks("https://feedback.example.com", 3, "updates");
    const token = unsubscribeToken(3, "updates");
    expect(links.pageUrl).toBe(`https://feedback.example.com/unsubscribe/${token}`);
    expect(links.apiUrl).toBe(`https://feedback.example.com/api/unsubscribe/${token}`);
  });
});

describe("email footers", () => {
  test("offer one-click unsubscribe and a link to preferences", () => {
    const links = unsubscribeLinks("https://feedback.example.com", 1, "digest");
    const html = preferencesFooter("https://feedback.example.com/account", links);
    expect(html).toContain(`href="${links.pageUrl}"`);
    expect(html).toContain("Unsubscribe from the weekly digest");
    expect(html).toContain('href="https://feedback.example.com/account"');
  });

  test("skip links that are not http(s)", () => {
    const links = unsubscribeLinks("javascript:alert(1)//", 1, "updates");
    expect(preferencesFooter("javascript:alert(1)", links)).toBe("");
  });
});
