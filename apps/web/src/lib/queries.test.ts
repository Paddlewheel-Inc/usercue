import { expect, test } from "bun:test";
import { VOTE_LIMIT_CODE } from "@usercue/shared";
import { ApiError } from "./api";
import { voteBudgetMayChange, voteBudgetStaleTime, voteErrorMessage } from "./queries";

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

test("a board without a vote limit loads the budget once", () => {
  expect(voteBudgetStaleTime({ limit: 0, used: 0 })).toBe(Number.POSITIVE_INFINITY);
  expect(voteBudgetStaleTime({ limit: 5, used: 2 })).toBe(30_000);
  expect(voteBudgetStaleTime(undefined)).toBe(30_000);
});

test("a vote refreshes the budget only when a limit could apply", () => {
  expect(voteBudgetMayChange({ limit: 0, used: 0 }, null)).toBe(false);
  expect(voteBudgetMayChange({ limit: 5, used: 2 }, null)).toBe(true);
  expect(voteBudgetMayChange(undefined, null)).toBe(true);
  const refused = new ApiError("You are out of votes.", 409, VOTE_LIMIT_CODE);
  expect(voteBudgetMayChange({ limit: 0, used: 0 }, refused)).toBe(true);
  expect(voteBudgetMayChange({ limit: 0, used: 0 }, new ApiError("Not found", 404))).toBe(false);
});
