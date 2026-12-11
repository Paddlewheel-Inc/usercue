import { expect, test } from "bun:test";
import { hostedAvailabilityNavigation, hostedAvailabilityURL } from "./hostedAvailability";

test("a cached app can open the router page without losing the current location", () => {
  const current = new URL("https://board.example.test/post/42?sort=new#comments");
  for (const state of ["starting", "unavailable"]) {
    const response = new Response(null, { status: 503, headers: { "X-UserCue-State": state } });
    const target = hostedAvailabilityURL(current, response);
    expect(target?.pathname).toBe("/post/42");
    expect(target?.searchParams.get("sort")).toBe("new");
    expect(target?.hash).toBe("#comments");
    expect(hostedAvailabilityNavigation.test(`${target?.pathname}${target?.search}`)).toBe(true);
    expect(current.searchParams.has("__usercue_status")).toBe(false);
  }
});

test("self-hosted errors and healthy or unknown hosts never cause a navigation", () => {
  const current = new URL("https://board.example.test/");
  for (const response of [
    new Response(null, { status: 200 }),
    new Response(null, { status: 500 }),
    new Response(null, { status: 503 }),
    new Response(null, { status: 204, headers: { "X-UserCue-State": "ready" } }),
    new Response(null, { status: 404, headers: { "X-UserCue-State": "missing" } }),
  ]) {
    expect(hostedAvailabilityURL(current, response)).toBeNull();
  }
  expect(hostedAvailabilityNavigation.test("/post/42?sort=new")).toBe(false);
});

test("an unavailable app cannot repeatedly navigate to the same status page", () => {
  const current = new URL("https://board.example.test/?__usercue_status=1");
  const response = new Response(null, { status: 503, headers: { "X-UserCue-State": "starting" } });
  expect(hostedAvailabilityURL(current, response)).toBeNull();
});
