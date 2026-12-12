import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Route, Router } from "wouter";
import { ApiError } from "../lib/api";
import { Profile } from "./Profile";

function render(error: Error) {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  client.setQueryData(["me"], { user: null });
  client
    .getQueryCache()
    .build(client, { queryKey: ["profile", 4] })
    .setState({ status: "error", error });
  const html = renderToStaticMarkup(
    createElement(Router, {
      ssrPath: "/profile/4",
      children: createElement(
        QueryClientProvider,
        { client },
        createElement(Route, { path: "/profile/:id" }, createElement(Profile)),
      ),
    }),
  );
  client.clear();
  return html;
}

test("a profile that fails to load offers to try again", () => {
  const html = render(new TypeError("Failed to fetch"));
  expect(html).toContain("Couldn&#x27;t load this profile");
  expect(html).toContain("Try again");
  expect(html).not.toContain("Profile not found");
});

test("a profile that doesn't exist says so", () => {
  const html = render(new ApiError("Not found", 404));
  expect(html).toContain("Profile not found");
  expect(html).not.toContain("Try again");
});
