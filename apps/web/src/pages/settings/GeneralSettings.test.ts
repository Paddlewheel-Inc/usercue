import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GeneralSettings } from "./GeneralSettings";

function render(prepare: (client: QueryClient) => void) {
  // No retry on mount, so the cached state stands for a tab whose fetch already ran.
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
  prepare(client);
  const html = renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(GeneralSettings)),
  );
  client.clear();
  return html;
}

const failedFetch = (client: QueryClient) =>
  client
    .getQueryCache()
    .build(client, { queryKey: ["settings"] })
    .setState({
      status: "error",
      fetchStatus: "idle",
      error: new Error("Bad gateway"),
    });

test("a failed background refetch keeps the settings on screen", () => {
  const html = render((client) => {
    client.setQueryData(["settings"], {
      allowGuestFeedback: true,
      changelogEnabled: true,
      changelogComments: true,
      changelogReactions: true,
      changelogRssUrl: "",
      assignmentMode: "manual",
      triage: { enabled: false, boards: [] },
      voteLimit: 0,
      uploadLimitEnabled: false,
    });
    failedFetch(client);
  });
  expect(html).toContain("Allow guests to post feedback without signing in");
  expect(html).not.toContain("Bad gateway");
});

test("a failed first load shows the error", () => {
  expect(render(failedFetch)).toContain("Bad gateway");
});
