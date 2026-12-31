import { expect, test } from "bun:test";
import { applyTagChoices, strayTags, type TagChoice, tagFits } from "./tagBoards";

const tag = (id: number, boardIds: number[]) => ({ id, name: `Tag ${id}`, color: "red", boardIds });
const tags = [tag(1, []), tag(2, [10]), tag(3, [10, 20]), tag(4, [20])];

test("a tag without boards fits everywhere", () => {
  expect(tags.filter((item) => tagFits(item, 20)).map((item) => item.id)).toEqual([1, 3, 4]);
  expect(tags.every((item) => tagFits(item, undefined))).toBe(true);
});

test("only the post's tags that don't fit the new board need a choice", () => {
  expect(strayTags([1, 2, 3], tags, 20).map((item) => item.id)).toEqual([2]);
  expect(strayTags([1, 3], tags, 20)).toEqual([]);
});

test("each tag is kept, replaced or removed", () => {
  const pick = (choice: TagChoice) => applyTagChoices([1, 2, 4], new Map([[2, choice]]));
  expect(pick("keep")).toEqual([1, 2, 4]);
  expect(pick("remove")).toEqual([1, 4]);
  expect(pick(3)).toEqual([1, 3, 4]);
  expect(pick(4)).toEqual([1, 4]);
});
