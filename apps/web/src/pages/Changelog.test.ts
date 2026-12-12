import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Route, Router } from "wouter";
import { ApiError } from "../lib/api";
import { Changelog } from "./Changelog";

const entry = {
  id: 5,
  title: "Dark mode is here",
  body: "<p>Now live.</p>",
  publicationStatus: "published",
  publishedAt: 1_765_000_000,
  createdAt: 1_765_000_000,
  linkedPosts: [],
  contributors: [],
  commentCount: 0,
  reactionsEnabled: false,
  commentsEnabled: false,
  reactions: [],
  comments: [],
};

function render(path: string, key: unknown[], data: unknown, error: Error) {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  client.setQueryData(["me"], { user: null, changelogEnabled: true });
  const query = client.getQueryCache().build(client, { queryKey: key });
  if (data !== undefined) client.setQueryData(key, data);
  query.setState({ status: "error", error });
  const html = renderToStaticMarkup(
    createElement(Router, {
      ssrPath: path,
      children: createElement(
        QueryClientProvider,
        { client },
        createElement(Route, { path: "/changelog/:id?" }, createElement(Changelog)),
      ),
    }),
  );
  client.clear();
  return html;
}

const offline = new TypeError("Failed to fetch");

test("a failed refresh keeps the changelog on screen", () => {
  const list = { enabled: true, entries: [entry] };
  const html = render("/changelog", ["changelog", "list", false], list, offline);
  expect(html).toContain("Dark mode is here");
  expect(html).not.toContain("Couldn&#x27;t load the changelog");
});

test("a failed refresh keeps an open update on screen", () => {
  const html = render("/changelog/5", ["changelog", 5, false], entry, offline);
  expect(html).toContain("Dark mode is here");
  expect(html).not.toContain("Update not found");
});

test("an update that has been taken down stops showing", () => {
  const gone = new ApiError("Not found", 404);
  const html = render("/changelog/5", ["changelog", 5, false], entry, gone);
  expect(html).toContain("Update not found");
  expect(html).not.toContain("Dark mode is here");
});

test("an update that fails to load offers to try again", () => {
  const html = render("/changelog/5", ["changelog", 5, false], undefined, offline);
  expect(html).toContain("Couldn&#x27;t load this update");
  expect(html).toContain("Try again");
  expect(html).not.toContain("Update not found");
});

test("an update that doesn't exist says so", () => {
  const html = render(
    "/changelog/5",
    ["changelog", 5, false],
    undefined,
    new ApiError("Not found", 404),
  );
  expect(html).toContain("Update not found");
  expect(html).not.toContain("Try again");
});
