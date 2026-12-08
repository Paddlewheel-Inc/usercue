import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Permission } from "@usercue/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import type { Post } from "../lib/api";
import { insertByVotes } from "../lib/queries";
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

test("a moved card lands among the most voted first, then the newest", () => {
  const card = (id: number, voteCount: number) => ({ ...post, id, voteCount }) as unknown as Post;
  const ids = (pages: Post[][]) => pages.map((page) => page.map((row) => row.id));
  const lane = [
    [card(1, 9), card(5, 4)],
    [card(2, 4), card(3, 1)],
  ];
  expect(ids(insertByVotes(lane, card(8, 6)))).toEqual([
    [1, 8, 5],
    [2, 3],
  ]);
  expect(ids(insertByVotes(lane, card(4, 4)))).toEqual([
    [1, 5],
    [4, 2, 3],
  ]);
  expect(ids(insertByVotes(lane, card(9, 0)))).toEqual([
    [1, 5],
    [2, 3, 9],
  ]);
  expect(ids(insertByVotes([], card(9, 0)))).toEqual([[9]]);
});
