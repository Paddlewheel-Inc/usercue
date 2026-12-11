import { expect, test } from "bun:test";
import { liveKeys } from "./live";

test("a visible tab refreshes every key the changed areas use", () => {
  const keys = liveKeys(["posts", "tags"], false);
  expect(keys).toContain("posts");
  expect(keys).toContain("post");
  expect(keys).toContain("tags");
  expect(keys).toContain("notifications");
});

test("a hidden tab only refreshes notifications, so the tab title count stays current", () => {
  expect(liveKeys(["posts", "tasks"], true)).toEqual(["notifications"]);
  expect(liveKeys(["tags", "boards"], true)).toEqual([]);
});
