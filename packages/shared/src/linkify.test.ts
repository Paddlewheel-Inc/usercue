import { expect, test } from "bun:test";
import { sanitizeHtml } from "./html";
import { findUrls, linkifyHtml } from "./linkify";

const render = (html: string) => sanitizeHtml(linkifyHtml(sanitizeHtml(html)));

test("links plain urls in text", () => {
  expect(render("<p>See https://example.com/docs.</p>")).toBe(
    '<p>See <a href="https://example.com/docs" target="_blank" rel="nofollow noopener noreferrer">https://example.com/docs</a>.</p>',
  );
});

test("leaves existing links alone", () => {
  const html = '<p><a href="https://example.com">https://example.com</a> and more</p>';
  expect(render(html)).toBe(sanitizeHtml(html));
});

test("keeps query strings and balanced brackets", () => {
  expect(render("<p>(https://example.com/a_(b)?x=1&amp;y=2)</p>")).toBe(
    '<p>(<a href="https://example.com/a_(b)?x=1&amp;y=2" target="_blank" rel="nofollow noopener noreferrer">https://example.com/a_(b)?x=1&amp;y=2</a>)</p>',
  );
});

test("ignores unsafe and partial urls", () => {
  expect(render("<p>javascript:alert(1) http:// https://nohost</p>")).toBe(
    "<p>javascript:alert(1) http:// https://nohost</p>",
  );
  expect(render('<p>https://x.com/"onmouseover="alert(1)</p>')).not.toMatch(/<a[^>]*onmouseover/);
});

test("skips mentions", () => {
  const html = '<p><span data-mention="2" contenteditable="false">@https://a.com</span></p>';
  expect(render(html)).toBe(sanitizeHtml(html));
});

test("finds urls with their offsets", () => {
  expect(findUrls("go to https://a.co/x, now")).toEqual([
    { start: 6, end: 20, url: "https://a.co/x" },
  ]);
});

test("leaves urls in code alone", () => {
  expect(render("<p><code>https://example.com</code></p><pre>curl https://example.com</pre>")).toBe(
    "<p><code>https://example.com</code></p><pre>curl https://example.com</pre>",
  );
});
