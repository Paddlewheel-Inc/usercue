import { describe, expect, test } from "bun:test";
import { isEmptyHtml, sanitizeHtml, stripHtml } from "./html";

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

describe("escaped attribute values", () => {
  test("a link with & keeps one level of escaping however often it is cleaned", () => {
    const once = sanitizeHtml('<a href="https://shop.example/s?q=red&amp;page=2">shop</a>');
    expect(once).toContain('href="https://shop.example/s?q=red&amp;page=2"');
    expect(sanitizeHtml(sanitizeHtml(once))).toBe(once);
  });

  test("alt text keeps one level of escaping", () => {
    const once = sanitizeHtml('<img src="/api/uploads/a.png" alt="Tom &amp; Jerry">');
    expect(once).toContain('alt="Tom &amp; Jerry"');
    expect(sanitizeHtml(once)).toBe(once);
  });

  test("only plain suggestion and update paths stay as internal links", () => {
    for (const href of ["/post/12", "/changelog/5"]) {
      expect(sanitizeHtml(`<a href="${href}">x</a>`)).toBe(`<a href="${href}">x</a>`);
    }
    for (const href of [
      "/changelog/5/../../admin",
      "//changelog/5",
      "/changelog/5?next=//evil.test",
      "/changelog/rss",
      "/changelog/5&quot; onclick=&quot;alert(1)",
      "/changelog/5&#10;javascript:alert(1)",
    ]) {
      expect(sanitizeHtml(`<a href="${href}">x</a>`)).not.toContain("href");
    }
  });

  test("escaped javascript links are still dropped", () => {
    for (const href of [
      "jav&#x61;script:alert(1)",
      "&#106;avascript:alert(1)",
      "java&#9;script:alert(1)",
      "javascript&#58;alert(1)",
      "javascript&colon;alert(1)",
    ]) {
      expect(sanitizeHtml(`<a href="${href}">x</a>`)).not.toContain("href");
    }
  });
});

test("plain text keeps entities people typed", () => {
  expect(stripHtml("<p>Use &amp;lt;b&amp;gt; tags</p>")).toBe("Use &lt;b&gt; tags");
  expect(stripHtml("<p>&quot;Quoted&quot; &amp; it&#39;s fine</p>")).toBe(`"Quoted" & it's fine`);
});

describe("code html", () => {
  test("keeps inline code and code blocks without attributes", () => {
    expect(sanitizeHtml('<p>Use <code class="x" onclick="y()">npm</code></p>')).toBe(
      "<p>Use <code>npm</code></p>",
    );
    expect(sanitizeHtml("<pre>a\n  b<script>x</script></pre>")).toBe("<pre>a\n  b</pre>");
  });
});

test("keeps subtext without attributes", () => {
  expect(sanitizeHtml('<div><small style="font-size:40px">fine print</small></div>')).toBe(
    "<div><small>fine print</small></div>",
  );
});

test("keeps quotes without attributes", () => {
  expect(sanitizeHtml('<blockquote cite="x"><div>Quoted</div></blockquote>')).toBe(
    "<blockquote><div>Quoted</div></blockquote>",
  );
});

test("plain text keeps a lone angle bracket and reads many quickly", () => {
  expect(stripHtml("1 < 2 <b>yes</b>")).toBe("1 < 2 yes");
  const started = performance.now();
  stripHtml("<".repeat(100_000));
  expect(performance.now() - started).toBeLessThan(1000);
});
