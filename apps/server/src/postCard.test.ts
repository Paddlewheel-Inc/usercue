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

  test("line text up with the edge its rectangle asks for", async () => {
    const frame = (extra: string) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect id="site" width="900" height="40" ${extra}/></svg>`;
    const cards = await Promise.all(
      ["", 'text-anchor="middle"', 'text-anchor="end"'].map((extra) =>
        renderTemplateCard(frame(extra), values),
      ),
    );
    expect(new Set(cards.map((card) => Bun.hash(card))).size).toBe(3);
  });
});
