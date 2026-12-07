import { describe, expect, test } from "bun:test";
import { isEmptyHtml, sanitizeHtml } from "./html";

const clip = `<video src="/api/uploads/clip.mp4" controls playsinline preload="metadata" contenteditable="false"></video>`;

describe("video html", () => {
  test("keeps an uploaded video and marks the first one as the lead", () => {
    const html = sanitizeHtml(
      `${clip}<p>After</p><video src="/api/uploads/second.webm" autoplay></video>`,
    );
    expect(html).toContain(
      '<video src="/api/uploads/clip.mp4" playsinline preload="metadata" contenteditable="false" data-lead></video>',
    );
    expect(html).toContain('<video src="/api/uploads/second.webm" playsinline></video>');
    expect(html).not.toContain("controls");
    expect(html).not.toContain("autoplay");
    expect(html.match(/data-lead/g)?.length).toBe(1);
  });

  test("drops a video without a safe source", () => {
    expect(sanitizeHtml('<video src="javascript:alert(1)" controls></video>text')).toBe("text");
    expect(sanitizeHtml("<video>hidden</video>text")).toBe("text");
    expect(sanitizeHtml('<video src="https://example.com/clip.mp4" controls></video>')).toBe("");
    expect(sanitizeHtml('<video src="/uploads/clip.mp4" controls></video>')).toContain(
      'src="/uploads/clip.mp4"',
    );
  });

  test("a video counts as content", () => {
    expect(isEmptyHtml(clip)).toBe(false);
    expect(isEmptyHtml("<p><br></p>")).toBe(true);
  });
});

describe("strikethrough html", () => {
  test("keeps struck text and normalizes strike and del", () => {
    expect(sanitizeHtml("<s>old</s>")).toBe("<s>old</s>");
    expect(sanitizeHtml("<strike>old</strike>")).toBe("<s>old</s>");
    expect(sanitizeHtml("<del>old</del> new")).toBe("<s>old</s> new");
  });

  test("drops attributes from struck text", () => {
    expect(sanitizeHtml('<s onclick="x()" style="color:red">old</s>')).toBe("<s>old</s>");
  });
});

describe("attribute escaping", () => {
  const payload = `<p><a href="mailto:x"href='mailto:y"onmouseover="location=\`https://youtu.be/dQw4w9WgXcQ\`"style="position:fixed;inset:0;"x="'>go</a></p>`;

  async function attributes(html: string) {
    const found: string[][] = [];
    await new HTMLRewriter()
      .on("a, img", {
        element(el) {
          found.push([...el.attributes].map(([name]) => name));
        },
      })
      .transform(new Response(html))
      .text();
    return found;
  }

  test("a quote inside a mailto href cannot open new attributes", async () => {
    const tags = await attributes(sanitizeHtml(payload));
    expect(tags).toEqual([["href", "target", "rel"]]);
  });

  test("sanitizing twice stays safe", async () => {
    const tags = await attributes(sanitizeHtml(sanitizeHtml(payload)));
    expect(tags).toEqual([["href", "target", "rel"]]);
  });

  test("escapes quotes and angle brackets in href", async () => {
    const html = sanitizeHtml(`<a href='mailto:a"b&d'>x</a><img src="https://e.test/a" alt="q">`);
    expect(html).toContain('href="mailto:a&quot;b&amp;d"');
    expect(await attributes(html)).toEqual([
      ["href", "target", "rel"],
      ["src", "alt"],
    ]);
  });
});
