import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PageTitle } from "./title";

function render(me: unknown) {
  const client = new QueryClient();
  client.setQueryData(["me"], me);
  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(PageTitle, { parts: ["Roadmap"] }),
    ),
  );
  client.clear();
  return html;
}

test("setting a page title renders nothing and works without a browser", () => {
  expect(render({ user: null, siteName: "Acme" })).toBe("");
  expect(render({ user: null })).toBe("");
  expect(render(undefined)).toBe("");
});
