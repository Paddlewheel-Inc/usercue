import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Route, Router } from "wouter";
import { ApiError } from "../lib/api";
import { PostPage } from "./Post";

function render(error: Error) {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  client.setQueryData(["me"], { user: null });
  client
    .getQueryCache()
    .build(client, { queryKey: ["post", 7] })
    .setState({ status: "error", error });
  const html = renderToStaticMarkup(
    createElement(Router, {
      ssrPath: "/post/7",
      children: createElement(
        QueryClientProvider,
        { client },
        createElement(Route, { path: "/post/:id" }, createElement(PostPage)),
      ),
    }),
  );
  client.clear();
  return html;
}

test("a post that fails to load offers to try again", () => {
  const html = render(new TypeError("Failed to fetch"));
  expect(html).toContain("Couldn&#x27;t load this post");
  expect(html).toContain("Try again");
  expect(html).not.toContain("Post not found");
});

test("a post that doesn't exist says so", () => {
  const html = render(new ApiError("Not found", 404));
  expect(html).toContain("Post not found");
  expect(html).not.toContain("Try again");
});
