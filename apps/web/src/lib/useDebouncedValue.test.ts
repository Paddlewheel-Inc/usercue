import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { settleAfter, useDebouncedValue } from "./useDebouncedValue";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("the first value shows straight away", () => {
  const Search = () => useDebouncedValue("dark mode", 250);
  expect(renderToStaticMarkup(createElement(Search))).toBe("dark mode");
});

test("only the last value of a burst settles, once it stops changing", async () => {
  const settled: string[] = [];
  const settle = (value: string) => settled.push(value);
  let cancel = settleAfter("d", 100, settle);
  for (const value of ["da", "dar", "dark"]) {
    await wait(20);
    cancel();
    cancel = settleAfter(value, 100, settle);
  }
  await wait(20);
  expect(settled).toEqual([]);
  await wait(150);
  expect(settled).toEqual(["dark"]);
});

test("a cancelled value never settles", async () => {
  const settled: string[] = [];
  settleAfter("dark", 10, (value) => settled.push(value))();
  await wait(30);
  expect(settled).toEqual([]);
});
