import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { Feedback, feedbackSearch } from "./Feedback";

const board = { id: 1, slug: "ideas", name: "Ideas", visibility: "public" };

function render(search: string, filters: Record<string, string>) {
  const client = new QueryClient();
  client.setQueryData(["me"], { user: null });
  client.setQueryData(["boards"], [board]);
  client.setQueryData(["posts", "pages", { board: "ideas", sort: "top", ...filters }], {
    pages: [[]],
    pageParams: [0],
  });
  const html = renderToStaticMarkup(
    createElement(Router, {
      ssrPath: "/",
      ssrSearch: search,
      children: createElement(QueryClientProvider, { client }, createElement(Feedback)),
    }),
  );
  client.clear();
  return html;
}

test("an empty board invites the first idea", () => {
  const html = render("", {});
  expect(html).toContain("Nothing here yet");
  expect(html).not.toContain("Clear filters");
});

test("a status filter that matches nothing offers to clear the filters", () => {
  const html = render("status=planned", { status: "planned" });
  expect(html).toContain("No matches");
  expect(html).toContain("Clear filters");
  expect(html).not.toContain("Be the first");
});

test("an extra filter that matches nothing offers to clear the filters", () => {
  const html = render("minVotes=5", { minVotes: "5" });
  expect(html).toContain("No matches");
  expect(html).toContain("Clear filters");
});

test("the search box has a name for screen readers", () => {
  expect(render("", {})).toContain('aria-label="Search posts"');
});

test("the chosen status and sort are marked as pressed", () => {
  const html = render("status=planned", { status: "planned" });
  expect(html).toMatch(/<button type="button" aria-pressed="false"[^>]*>All<\/button>/);
  expect(html).toMatch(/<button type="button" aria-pressed="true"[^>]*>Top<\/button>/);
  expect(html).toMatch(/<button type="button" aria-pressed="false"[^>]*>New<\/button>/);
});

test("a cold load waits for the board list before asking for posts", () => {
  const client = new QueryClient();
  client.setQueryData(["me"], { user: null });
  renderToStaticMarkup(
    createElement(Router, {
      ssrPath: "/",
      children: createElement(QueryClientProvider, { client }, createElement(Feedback)),
    }),
  );
  const waiting = (key: string) =>
    client
      .getQueryCache()
      .findAll({ queryKey: [key] })
      .map(({ options }) => ("enabled" in options ? options.enabled : true));
  expect(waiting("posts")).toEqual([false]);
  expect(waiting("counts")).toEqual([false]);
  client.clear();
});

test("changing a filter keeps the other filters", () => {
  expect(feedbackSearch("status=planned&new=1", { sort: "new" })).toBe("status=planned&sort=new");
  expect(feedbackSearch("sort=new", { sort: "top" })).toBe("");
});

test("changing a filter clears a sign-in error from the address", () => {
  expect(feedbackSearch("error=Sign-in+failed&status=planned", { sort: "new" })).toBe(
    "status=planned&sort=new",
  );
});

test("a search in the address fills the search box and filters the posts", () => {
  const html = render("q=dark", { q: "dark" });
  expect(html).toContain('value="dark"');
  expect(html).toContain("No matches");
});
