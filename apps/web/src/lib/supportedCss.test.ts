import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { PublicLayout } from "../components/PublicLayout";
import { Embed } from "../pages/Embed";
import { DARK_THEME_SELECTOR, SUPPORTED_CLASSES, SUPPORTED_VARIABLES } from "./supportedCss";

const styles = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

function declarations(selector: string) {
  const start = styles.indexOf(`\n${selector} {\n`);
  expect(start, `styles.css has no ${selector} block`).toBeGreaterThan(-1);
  const body = styles.slice(start, styles.indexOf("\n}", start));
  return new Set(Array.from(body.matchAll(/^\s*(--[\w-]+)\s*:/gm), (match) => match[1]));
}

test.each([":root", DARK_THEME_SELECTOR])("%s sets every supported variable", (selector) => {
  const declared = declarations(selector);
  for (const { name } of SUPPORTED_VARIABLES) {
    expect(declared.has(name), `${selector} doesn't set ${name}`).toBe(true);
  }
});

function classesIn(ui: ReactNode, me: Record<string, unknown> = {}) {
  const client = new QueryClient();
  client.setQueryData(["me"], {
    user: null,
    changelogEnabled: true,
    season: { theme: "off", hats: true, effects: true },
    ...me,
  });
  const html = renderToStaticMarkup(
    createElement(Router, {
      ssrPath: "/",
      children: createElement(QueryClientProvider, { client }, ui),
    }),
  );
  client.clear();
  return new Set(
    Array.from(html.matchAll(/class="([^"]*)"/g), (match) => match[1])
      .join(" ")
      .split(/\s+/),
  );
}

const layout = (hideBranding: boolean) =>
  classesIn(createElement(PublicLayout, null, createElement("p", null, "Page")), { hideBranding });

test.each([false, true])("public pages keep their classes (branding hidden: %p)", (hidden) => {
  const classes = layout(hidden);
  for (const name of ["uc-public", "uc-header", "uc-main", "uc-footer"]) {
    expect(classes.has(name), `public page has no .${name}`).toBe(true);
  }
});

test("embeds keep their class", () => {
  expect(classesIn(createElement(Embed, { kind: "roadmap" })).has("uc-embed")).toBe(true);
});

test("every supported class is on a page", () => {
  const rendered = new Set([
    ...layout(false),
    ...layout(true),
    ...classesIn(createElement(Embed, { kind: "roadmap" })),
  ]);
  for (const { name } of SUPPORTED_CLASSES) {
    expect(rendered.has(name), `no page renders .${name}`).toBe(true);
  }
});
