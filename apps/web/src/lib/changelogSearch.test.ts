import { expect, test } from "bun:test";
import { markdownToHtml } from "@usercue/shared";
import { matchesUpdate, readSection } from "./changelogSearch";

const entry = {
  title: "Version 2",
  body: markdownToHtml("## New\n\n- Dark **mode** & more\n\n## Fixed\n\n- Slow boards", {
    headings: true,
    sections: true,
  }),
};

test("updates match on their title and the text people read", () => {
  for (const search of ["", "  ", "version", "dark mode", "mode & more", "SLOW"]) {
    expect(matchesUpdate(entry, search)).toBe(true);
  }
  for (const search of ["light", "strong", "data-section", "&amp;"]) {
    expect(matchesUpdate(entry, search)).toBe(false);
  }
});

test("a section narrows the search", () => {
  expect(matchesUpdate(entry, "", "Fixed")).toBe(true);
  expect(matchesUpdate(entry, "", "Removed")).toBe(false);
  expect(matchesUpdate(entry, "slow", "New")).toBe(true);
  expect(matchesUpdate(entry, "light", "New")).toBe(false);
});

test("only known sections are read from the address", () => {
  expect(readSection("fixed")).toBe("Fixed");
  expect(readSection("nope")).toBeUndefined();
  expect(readSection(null)).toBeUndefined();
});
