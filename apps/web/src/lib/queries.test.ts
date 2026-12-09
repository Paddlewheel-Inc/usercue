import { expect, test } from "bun:test";
import { ApiError } from "./api";
import { voteErrorMessage } from "./queries";

test("a vote the server refuses explains why", () => {
  expect(voteErrorMessage(new ApiError("You've used all your votes", 409))).toBe(
    "You've used all your votes",
  );
  expect(voteErrorMessage(new ApiError("Something went wrong", 500))).toBe("Something went wrong");
});

test("a vote that never reaches the server asks people to check their connection", () => {
  expect(voteErrorMessage(new TypeError("Failed to fetch"))).toBe(
    "Your vote didn't save. Check your connection and try again.",
  );
});
