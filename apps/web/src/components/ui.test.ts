import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar, ErrorText, VoteButton } from "./ui";

function render(element: ReactElement) {
  const client = new QueryClient();
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, element));
  client.clear();
  return html;
}

test("the vote button's name includes the vote count", () => {
  const vote = (count: number, voted: boolean) =>
    render(createElement(VoteButton, { count, voted, onClick: () => {}, postId: 7 }));
  expect(vote(12, false)).toContain('aria-label="Upvote, 12 votes"');
  expect(vote(12, false)).toContain('aria-pressed="false"');
  expect(vote(1, true)).toContain('aria-label="Upvote, 1 vote"');
  expect(vote(1, true)).toContain('aria-pressed="true"');
});

test("error text is announced as an alert", () => {
  expect(render(createElement(ErrorText, { error: new Error("Name is taken") }))).toBe(
    '<p role="alert" class="text-xs text-rose-500">Name is taken</p>',
  );
  expect(render(createElement(ErrorText, { error: null }))).toBe("");
});

test("avatar pictures load when they come near the screen", () => {
  const html = render(createElement(Avatar, { name: "Ada", src: "/uploads/ada.png" }));
  expect(html).toContain('loading="lazy"');
  expect(html).toContain('decoding="async"');
});
