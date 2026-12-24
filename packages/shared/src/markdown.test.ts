import { describe, expect, test } from "bun:test";
import { markdownToHtml } from "./markdown";

const options = { headings: true, sections: true };

describe("changelog markdown", () => {
  test("section headings tag the bullets beneath them", () => {
    const html = markdownToHtml(
      "## New\n- Dark mode\n- **Bold** tweaks\n\n## Fixed\n- Login loop",
      options,
    );
    expect(html).toContain('<span data-section="New" contenteditable="false">New</span> Dark mode');
    expect(html).toContain("<b>Bold</b> tweaks");
    expect(html).toContain(
      '<span data-section="Fixed" contenteditable="false">Fixed</span> Login loop',
    );
    expect(html).not.toContain("<h2>");
  });

  test("bracket tags work inline", () => {
    const html = markdownToHtml("[Removed] Legacy export\n- [Changed] Faster search", options);
    expect(html).toContain('data-section="Removed"');
    expect(html).toContain('data-section="Changed"');
  });

  test("subheadings keep the section and blank lines add spacing", () => {
    const html = markdownToHtml(
      "## New\n### Triage\n- One\n\n- Two\n\n\n### More\n- Three",
      options,
    );
    expect(html.match(/data-section="New"/g)?.length).toBe(3);
    expect(html).toContain("<h3>Triage</h3>");
    expect(html.match(/<div><br><\/div>/g)?.length).toBe(2);
  });

  test("other headings and lists render normally", () => {
    const html = markdownToHtml("## Highlights\n- one\n- two", options);
    expect(html).toBe("<h2>Highlights</h2><ul><li>one</li><li>two</li></ul>");
  });

  test("links to other updates keep their path", () => {
    expect(markdownToHtml("[Dark mode](/changelog/5)", options)).toBe(
      '<a href="/changelog/5">Dark mode</a>',
    );
  });

  test("unsafe markup is neutralised", () => {
    const html = markdownToHtml("<script>alert(1)</script> [x](javascript:alert(1))", options);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<a");
  });
});

describe("strikethrough markdown", () => {
  test("double tildes strike the text through", () => {
    const html = markdownToHtml("- ~~Old~~ and **new**", options);
    expect(html).toContain("<s>Old</s>");
    expect(html).toContain("<b>new</b>");
  });
});

test("links with & in the query are escaped once", () => {
  expect(markdownToHtml("[x](https://a.example/?a=1&b=2)")).toContain(
    'href="https://a.example/?a=1&amp;b=2"',
  );
});

describe("code markdown", () => {
  test("backticks make inline code and keep its contents as typed", () => {
    expect(markdownToHtml("Run `**bun** test` now")).toBe("Run <code>**bun** test</code> now");
  });

  test("fences make a code block that keeps lines and escapes markup", () => {
    const html = markdownToHtml(
      "Before\n```ts\nconst a = 1 < 2;\n\n- not a list\n```\nAfter",
      options,
    );
    expect(html).toBe(
      "<div>Before</div><pre>const a = 1 &lt; 2;\n\n- not a list</pre><div>After</div>",
    );
  });

  test("an unclosed fence runs to the end and an empty one is dropped", () => {
    expect(markdownToHtml("```\nline one\nline two")).toBe("<pre>line one\nline two</pre>");
    expect(markdownToHtml("```\n```\nText")).toBe("<div>Text</div>");
  });
});

describe("nested inline markdown", () => {
  const link = (href: string, label: string) =>
    `<a href="${href}" target="_blank" rel="nofollow noopener noreferrer">${label}</a>`;

  test("formatting keeps the code and links inside it", () => {
    expect(markdownToHtml("**Run `bun test`**")).toBe("<b>Run <code>bun test</code></b>");
    expect(markdownToHtml("**[docs](https://x.com)**")).toBe(
      `<b>${link("https://x.com/", "docs")}</b>`,
    );
    expect(markdownToHtml("*see [the `bun` docs](https://x.com)*")).toBe(
      `<i>see ${link("https://x.com/", "the <code>bun</code> docs")}</i>`,
    );
  });

  test("code in a link label stays code", () => {
    expect(markdownToHtml("[`code`](https://x.com)")).toBe(
      link("https://x.com/", "<code>code</code>"),
    );
  });

  test("code never ends up inside an attribute", () => {
    expect(markdownToHtml("![a `b` c](https://x.com/a.png)")).toBe(
      '<img src="https://x.com/a.png" alt="a b c">',
    );
    expect(markdownToHtml("[x](https://a.com/`y`)")).toBe("[x](https://a.com/<code>y</code>)");
    expect(markdownToHtml("![a](https://x.com/`b`.png)")).toBe(
      "![a](https://x.com/<code>b</code>.png)",
    );
  });

  test("private-use placeholder characters people type are dropped", () => {
    expect(markdownToHtml("`\uE0000\uE001` and \uE0000\uE001")).toBe("<code>0</code> and 0");
  });
});

describe("subtext markdown", () => {
  test("-# makes a line of subtext that keeps inline formatting", () => {
    expect(
      markdownToHtml(
        "## New\n- Faster search\n-# Cloud users without **auto updates** update by hand",
        options,
      ),
    ).toBe(
      '<div><span data-section="New" contenteditable="false">New</span> Faster search</div><div><small>Cloud users without <b>auto updates</b> update by hand</small></div>',
    );
  });

  test("a hash without the dash stays a heading", () => {
    expect(markdownToHtml("# Title\n-#no space", { headings: true })).toBe(
      "<h2>Title</h2><div>-#no space</div>",
    );
  });
});

describe("quote markdown", () => {
  test("lines that start with > become one quote", () => {
    expect(markdownToHtml("Earlier:\n> **Please** add this\n>\n> soon\nThanks")).toBe(
      "<div>Earlier:</div><blockquote><div><b>Please</b> add this</div><div><br></div><div>soon</div></blockquote><div>Thanks</div>",
    );
  });

  test("a > without a space stays text", () => {
    expect(markdownToHtml(">_< oops")).toBe("&gt;_&lt; oops");
  });
});
