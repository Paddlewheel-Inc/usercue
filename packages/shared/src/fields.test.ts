import { expect, test } from "bun:test";
import {
  type BoardField,
  bodyLength,
  buildFormTitle,
  checkFieldValue,
  fillPattern,
  requirementProblem,
} from "./fields";

const field = (patch: Partial<BoardField>): BoardField => ({
  id: 1,
  kind: "short_text",
  label: "Version",
  help: "",
  required: false,
  staffOnly: false,
  options: [],
  ...patch,
});

test("checks each field kind", () => {
  expect(checkFieldValue(field({ required: true }), "  ")).toEqual({
    ok: false,
    error: "Version is required.",
  });
  expect(checkFieldValue(field({}), undefined)).toEqual({ ok: true, value: null });
  expect(checkFieldValue(field({ kind: "number" }), "4.50")).toEqual({ ok: true, value: "4.5" });
  expect(checkFieldValue(field({ kind: "number" }), "four").ok).toBe(false);
  expect(checkFieldValue(field({ kind: "checkbox" }), true)).toEqual({ ok: true, value: "yes" });
  expect(checkFieldValue(field({ kind: "checkbox", required: true }), false).ok).toBe(false);
  expect(checkFieldValue(field({ kind: "select", options: ["A", "B"] }), "B").ok).toBe(true);
  expect(checkFieldValue(field({ kind: "select", options: ["A", "B"] }), "C").ok).toBe(false);
  expect(checkFieldValue(field({ kind: "url" }), "https://example.com/a").ok).toBe(true);
  expect(checkFieldValue(field({ kind: "url" }), "javascript:alert(1)").ok).toBe(false);
  expect(checkFieldValue(field({}), "x".repeat(201)).ok).toBe(false);
  expect(checkFieldValue(field({ kind: "long_text" }), "x".repeat(201)).ok).toBe(true);
});

test("fills patterns by field label", () => {
  const fields = [field({}), field({ id: 2, kind: "checkbox", label: "Blocking" })];
  expect(fillPattern("{version} / {Blocking} / {Other}", fields, { "1": "2.0", "2": true })).toBe(
    "2.0 / Yes / {Other}",
  );
  expect(buildFormTitle("Bug in  {Version} ", fields, {}, 140)).toBe("Bug in");
});

test("reports the first unmet requirement", () => {
  const rules = { titleMin: 5, titleMax: 10, bodyMin: 3, bodyMax: 6, bodyRequired: false };
  expect(requirementProblem(rules, "Hi", "<p>Hello</p>")).toBe(
    "The title needs at least 5 characters.",
  );
  expect(requirementProblem(rules, "Hello there friend", null)).toBe(
    "The title can be up to 10 characters.",
  );
  expect(requirementProblem(rules, "Hello", "<p>a</p>")).toBe(
    "The description needs at least 3 characters.",
  );
  expect(requirementProblem(rules, "Hello", "<p>abcdefg</p>")).toBe(
    "The description can be up to 6 characters.",
  );
  expect(requirementProblem(rules, "Hello", null)).toBeNull();
  expect(
    requirementProblem(
      { titleMin: 0, titleMax: 0, bodyMin: 0, bodyMax: 0, bodyRequired: false },
      "",
      "",
    ),
  ).toBeNull();
});

test("asks for a description when one is required", () => {
  const rules = { titleMin: 0, titleMax: 0, bodyMin: 0, bodyMax: 0, bodyRequired: true };
  const template = "### Steps to reproduce";
  const asked = "The description needs some text or an image.";
  expect(requirementProblem(rules, "Hello", "")).toBe(asked);
  expect(requirementProblem(rules, "Hello", "<p> </p>")).toBe(asked);
  expect(requirementProblem(rules, "Hello", "<h3>Steps to reproduce</h3>", template)).toBe(asked);
  expect(requirementProblem(rules, "Hello", "<p>It crashes</p>")).toBeNull();
  expect(requirementProblem(rules, "Hello", '<p><img src="/api/uploads/a.png"></p>')).toBeNull();
  expect(requirementProblem(rules, "Hello", null)).toBeNull();
  expect(requirementProblem({ ...rules, bodyRequired: false }, "Hello", "")).toBeNull();
});

test("leaves template text out of the description length", () => {
  const template = "### Steps to reproduce\n1. \n\n### What did you expect?";
  const body = "<h3>Steps to reproduce</h3><ol><li>Open it</li></ol><h3>What did you expect?</h3>";
  expect(bodyLength(body, template)).toBe("Open it".length);
  expect(bodyLength("<p>Hello there</p>")).toBe(11);
});
