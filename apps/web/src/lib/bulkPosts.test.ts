import { expect, test } from "bun:test";
import { updateEach, withoutTag, withTag } from "./bulkPosts";

test("one failure doesn't stop the rest and is reported with its reason", async () => {
  const done: number[] = [];
  const progress: number[] = [];
  const failures = await updateEach(
    [1, 2, 3],
    async (id) => {
      if (id === 2) throw new Error("That tag isn't used on this board.");
      done.push(id);
    },
    (count) => progress.push(count),
  );
  expect(done).toEqual([1, 3]);
  expect(progress).toEqual([1, 2, 3]);
  expect(failures).toEqual([{ post: 2, message: "That tag isn't used on this board." }]);
});

test("suggestions are updated one at a time", async () => {
  let running = 0;
  let most = 0;
  await updateEach(
    [1, 2, 3, 4],
    async () => {
      most = Math.max(most, ++running);
      await Promise.resolve();
      running--;
    },
    () => {},
  );
  expect(most).toBe(1);
});

test("adding or removing a tag leaves the others alone", () => {
  expect(withTag([1, 2], 3)).toEqual([1, 2, 3]);
  expect(withTag([1, 2], 2)).toEqual([1, 2]);
  expect(withoutTag([1, 2, 3], 2)).toEqual([1, 3]);
  expect(withoutTag([1], 2)).toEqual([1]);
});
