import { expect, test } from "bun:test";
import { unknownPlaceholders } from "./emailTemplates";
import { fillTemplate } from "./template";

test("fills known placeholders and leaves the rest alone", () => {
  expect(fillTemplate("{status}: {post} {nope}", { status: "Planned", post: "Dark mode" })).toBe(
    "Planned: Dark mode {nope}",
  );
});

test("escapes text and values separately and wraps only values", () => {
  const escape = (value: string) => value.replace(/</g, "&lt;");
  const wrap = (value: string) => `<b>${value}</b>`;
  expect(fillTemplate("<i> {post}", { post: "<script>" }, wrap, escape)).toBe(
    "&lt;i> <b>&lt;script></b>",
  );
});

test("reports placeholders a kind doesn't offer", () => {
  expect(unknownPlaceholders("invite", "{site} {post} {site} {actor}")).toEqual(["post", "actor"]);
  expect(unknownPlaceholders("status", "{status} {post} {site}")).toEqual([]);
});
