import { expect, test } from "bun:test";
import { pageTitle } from "./index";

test("a page title ends with the workspace name", () => {
  expect(pageTitle(["Roadmap"], "Acme Feedback")).toBe("Roadmap · Acme Feedback");
  expect(pageTitle(["Dark mode for the whole app"], "Acme Feedback")).toBe(
    "Dark mode for the whole app · Acme Feedback",
  );
});

test("nested pages list the most specific part first", () => {
  expect(pageTitle(["Community", "Settings"], "Acme Feedback")).toBe(
    "Community · Settings · Acme Feedback",
  );
});

test("the board home is just the workspace name", () => {
  expect(pageTitle([], "Acme Feedback")).toBe("Acme Feedback");
  expect(pageTitle([false, null, undefined, "", "  "], "Acme Feedback")).toBe("Acme Feedback");
});

test("a workspace without a name falls back to UserCue", () => {
  expect(pageTitle(["Roadmap"], "")).toBe("Roadmap · UserCue");
  expect(pageTitle(["Roadmap"], "   ")).toBe("Roadmap · UserCue");
});

test("parts are trimmed, collapsed and not repeated", () => {
  expect(pageTitle(["  Dark\n mode  "], " Acme ")).toBe("Dark mode · Acme");
  expect(pageTitle(["Acme", "Roadmap", "Roadmap"], "Acme")).toBe("Roadmap · Acme");
});

test("unread counts go in front", () => {
  expect(pageTitle(["Messages"], "Acme", 3)).toBe("(3) Messages · Acme");
  expect(pageTitle([], "Acme", 0)).toBe("Acme");
  expect(pageTitle([], "Acme", 250)).toBe("(99+) Acme");
});
