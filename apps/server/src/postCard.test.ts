import { describe, expect, test } from "bun:test";
import { renderTemplateCard } from "./og";
import { fillPostCard, postCardProblem, STARTER_POST_CARD } from "./postCard";

const values = {
  title: 'A "quoted" <title>',
  description: "",
  status: "Planned",
  board: "Ideas",
  author: "Sam",
  site: "Acme",
};

describe("post card templates", () => {
  test("refuse links to files and other sites", () => {
    for (const href of ["/etc/passwd", "https://example.test/a.png", "&#47;etc"]) {
      expect(postCardProblem(`<svg><image xlink:href="${href}"/></svg>`)).not.toBeNull();
    }
    expect(postCardProblem("<!DOCTYPE svg><svg></svg>")).not.toBeNull();
    expect(postCardProblem(STARTER_POST_CARD)).toBeNull();
  });

  test("escape text variables", async () => {
    const filled = await fillPostCard("<svg><text>{title}</text></svg>", values, []);
    expect(filled).not.toContain("<title>");
  });

  test("draw the starter template", async () => {
    const png = await renderTemplateCard(STARTER_POST_CARD, values);
    expect(png.length).toBeGreaterThan(1000);
  });
});
