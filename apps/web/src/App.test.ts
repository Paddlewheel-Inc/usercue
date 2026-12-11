import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { App } from "./App";

function render(me: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  if (me) client.setQueryData(["me"], me);
  client
    .getQueryCache()
    .build(client, { queryKey: ["me"] })
    .setState({
      status: "error",
      error: new TypeError("Failed to fetch"),
      fetchStatus: "idle",
    });
  const html = renderToStaticMarkup(
    createElement(Router, {
      ssrPath: "/missing-page",
      children: createElement(QueryClientProvider, { client }, createElement(App)),
    }),
  );
  client.clear();
  return html;
}

test("a failed refresh keeps the loaded site on screen", () => {
  const html = render({
    user: null,
    errorPages: {
      error: { title: "", message: "" },
      notFound: { enabled: true, title: "", message: "" },
    },
  });
  expect(html).toContain("Loading page");
  expect(html).not.toContain("reach the server");
});

test("a first load that fails says the server can't be reached", () => {
  expect(render(null)).toContain("reach the server");
});
