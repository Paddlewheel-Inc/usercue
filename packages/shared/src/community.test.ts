import { expect, test } from "bun:test";
import { normalizeBio } from "./community";

test("bios are trimmed, keep single line breaks and lose extra blank lines", () => {
  expect(normalizeBio("  Hello there  ")).toBe("Hello there");
  expect(normalizeBio("Line one\nLine two")).toBe("Line one\nLine two");
  expect(normalizeBio("One\r\n\r\n\r\n\r\nTwo")).toBe("One\n\nTwo");
  expect(normalizeBio("One   \n  \n \n\nTwo\n\n")).toBe("One\n\nTwo");
  expect(normalizeBio("\n\n  \n")).toBe("");
});
