import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VisitorGuide } from "./VisitorGuide";

test("the guide clips wait until they are on screen before loading", () => {
  const client = new QueryClient();
  client.setQueryData(["me"], { user: null, visitorGuide: true });
  const html = renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(VisitorGuide)),
  );
  client.clear();
  const videos = html.match(/<video[^>]*>/g) ?? [];
  expect(videos).toHaveLength(3);
  for (const video of videos) {
    expect(video).toContain('preload="none"');
    expect(video).not.toContain("autoplay");
  }
});
