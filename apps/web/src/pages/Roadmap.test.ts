import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Permission } from "@usercue/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { Roadmap } from "./Roadmap";

const post = {
  id: 7,
  title: "Dark mode",
  body: "",
  status: "planned",
  boardName: "Ideas",
  voteCount: 3,
  voted: false,
  tags: [],
  authorName: "Sofia",
  authorAvatar: null,
  visibility: "public",
  boardVisibility: "public",
};

function render(permissions: Permission[] | null, path = "/roadmap") {
  const client = new QueryClient();
  client.setQueryData(["me"], {
    user: permissions && { id: 1, name: "Ava", permissions, staff: permissions.length > 0 },
  });
  client.setQueryData(["posts", "pages", { status: "planned" }], {
    pages: [[post]],
    pageParams: [0],
  });
  const html = renderToStaticMarkup(
    createElement(Router, {
      ssrPath: path,
      children: createElement(QueryClientProvider, { client }, createElement(Roadmap)),
    }),
  );
  client.clear();
  expect(html).toContain("Dark mode");
  return html;
}

test("people who can change a post's status can drag roadmap cards", () => {
  expect(render(["dashboard", "change_post_status"])).toContain('draggable="true"');
});

test("nobody else can drag roadmap cards", () => {
  expect(render(null)).not.toContain('draggable="true"');
  expect(render(["dashboard", "manage_posts"])).not.toContain('draggable="true"');
});

test("roadmap embeds never drag cards", () => {
  expect(render(["change_post_status"], "/embed/roadmap")).not.toContain('draggable="true"');
});
