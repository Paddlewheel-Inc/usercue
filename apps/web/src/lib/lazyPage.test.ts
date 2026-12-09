import { expect, test } from "bun:test";
import { type ComponentType, createElement, Suspense } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { lazyPage } from "./lazyPage";

function render(Page: ComponentType) {
  return renderToStaticMarkup(
    createElement(Suspense, { fallback: "loading" }, createElement(Page)),
  );
}

test("a page waits for its code the first time", () => {
  const Page = lazyPage(async () => () => "hello");
  expect(render(Page)).toBe("loading");
});

test("a preloaded page shows straight away instead of the fallback", async () => {
  let loads = 0;
  const Page = lazyPage(async () => {
    loads += 1;
    return () => "hello";
  });
  await Page.preload();
  await Page.preload();
  expect(render(Page)).toBe("hello");
  expect(loads).toBe(1);
});

test("a failed preload can be tried again", async () => {
  let fail = true;
  const Page = lazyPage(async () => {
    if (fail) throw new Error("offline");
    return () => "hello";
  });
  await expect(Page.preload()).rejects.toThrow("offline");
  fail = false;
  await Page.preload();
  expect(render(Page)).toBe("hello");
});
