import { expect, test } from "bun:test";
import { changelogText } from "./notify";

const bold = (label: string) => `**${label}**`;

test("chat posts keep code blocks as fenced code", () => {
  const html =
    "<div>Run this:</div><pre>if (a &lt; b) {\n  go();\n}</pre><div>Then <code>bun &amp; go</code></div>";
  expect(changelogText(html, bold, true)).toBe(
    "Run this:\n```\nif (a < b) {\n  go();\n}\n```\nThen `bun & go`",
  );
  expect(changelogText(html, bold)).toBe("Run this:\nif (a < b) {\n  go();\n}\nThen bun & go");
});
