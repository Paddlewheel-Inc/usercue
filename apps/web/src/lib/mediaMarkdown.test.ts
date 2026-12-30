import { expect, test } from "bun:test";
import { markdownToHtml } from "@usercue/shared";
import { insertMedia } from "./mediaMarkdown";

const IMAGE = "/api/uploads/abcdefghijklmnop.png";

test("media goes on its own line where the caret was", () => {
  const { text, caret } = insertMedia("Before\nAfter", 6, "shot.png", IMAGE);
  expect(text).toBe(`Before\n![shot](${IMAGE})\nAfter`);
  expect(text.slice(caret)).toBe("After");
  expect(insertMedia("", 0, "shot.png", IMAGE).text).toBe(`![shot](${IMAGE})\n`);
});

test("file names can't break the image", () => {
  const { text } = insertMedia("", 0, 'a](x) `b` "><script>.png', IMAGE);
  const html = markdownToHtml(text);
  expect(html).toContain(`<img src="${IMAGE}"`);
  expect(html).not.toContain("<script");
});

test("an uploaded video shows as a video", () => {
  const { text } = insertMedia("", 0, "demo.mp4", "/api/uploads/abcdefghijklmnop.mp4");
  expect(markdownToHtml(text)).toContain('<video src="/api/uploads/abcdefghijklmnop.mp4"');
});
