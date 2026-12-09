import { expect, test } from "bun:test";
import { filterUsers } from "./userSearch";

const users = [
  { id: 1, name: "Ava Lindqvist", email: "ava@example.com" },
  { id: 2, name: "Ben Okafor", email: "ben.okafor@studio.io" },
  { id: 3, name: "Chloé Martin", email: "chloe@example.com" },
];

const ids = (list: { id: number }[]) => list.map((user) => user.id);

test("an empty or blank search keeps everyone", () => {
  expect(filterUsers(users, "")).toBe(users);
  expect(filterUsers(users, "   ")).toBe(users);
});

test("matches part of a name, ignoring case", () => {
  expect(ids(filterUsers(users, "okaf"))).toEqual([2]);
  expect(ids(filterUsers(users, "LINDQVIST"))).toEqual([1]);
  expect(ids(filterUsers(users, "chloé"))).toEqual([3]);
});

test("matches part of an email address", () => {
  expect(ids(filterUsers(users, "studio.io"))).toEqual([2]);
  expect(ids(filterUsers(users, "@example"))).toEqual([1, 3]);
});

test("trims the search before matching", () => {
  expect(ids(filterUsers(users, "  ben  "))).toEqual([2]);
});

test("returns nobody when nothing matches", () => {
  expect(filterUsers(users, "zelda")).toEqual([]);
});

test("people without an email are matched by name and skipped by other searches", () => {
  const withMissing = [...users, { id: 4, name: "Dana Reyes", email: null }];
  expect(ids(filterUsers(withMissing, "dana"))).toEqual([4]);
  expect(ids(filterUsers(withMissing, "@example"))).toEqual([1, 3]);
});
