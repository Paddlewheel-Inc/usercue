import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { EditedLabel, HistoryList, type Version } from "./EditHistory";

const now = Math.floor(Date.now() / 1000);

const versions: Version[] = [
  {
    id: null,
    current: true,
    title: "Dark theme",
    body: "<p>Second</p>",
    authorName: "Ada",
    authorAvatar: null,
    createdAt: now - 60,
  },
  {
    id: 7,
    current: false,
    title: "Dark mode",
    body: "<p>First</p>",
    authorName: "Grace",
    authorAvatar: null,
    createdAt: now - 3600,
  },
];

function render(element: ReactElement) {
  const client = new QueryClient();
  client.setQueryData(["me"], { user: null });
  const html = renderToStaticMarkup(
    createElement(Router, {
      ssrPath: "/post/1",
      children: createElement(QueryClientProvider, { client }, element),
    }),
  );
  client.clear();
  return html;
}

test("the edited label is a button that opens the history", () => {
  const html = render(createElement(EditedLabel, { target: { postId: 1 }, editedAt: now }));
  expect(html).toMatch(/<button type="button"[^>]*aria-haspopup="dialog"[^>]*>Edited<\/button>/);
});

test("history lists the current version first, then older versions", () => {
  const html = render(createElement(HistoryList, { versions, showTitle: true }));
  expect(html.indexOf("Dark theme")).toBeLessThan(html.indexOf("Dark mode"));
  expect(html.indexOf("Ada")).toBeLessThan(html.indexOf("Grace"));
  expect(html).toContain("Current");
  expect(html).toContain("<p>First</p>");
  expect(html).not.toContain(">Delete<");
});

test("comment history leaves out titles and staff get a delete button on old versions", () => {
  const html = render(
    createElement(HistoryList, { versions, showTitle: false, onDelete: () => {} }),
  );
  expect(html).not.toContain("Dark theme");
  expect(html.match(/>Delete</g)?.length).toBe(1);
});
