import { expect, test } from "bun:test";
import { parseCsv } from "@usercue/shared";
import type { Post } from "./api";
import { csvText } from "./csv";
import { collectPosts, postRows } from "./exportPosts";

const post = (id: number, extra: Partial<Post> = {}) =>
  ({
    id,
    title: `Idea ${id}`,
    body: "<p>First line</p><p>Second &amp; third</p>",
    boardName: "Ideas",
    status: "planned",
    tags: [
      { id: 1, name: "Bug", color: "red" },
      { id: 2, name: "Web", color: "blue" },
    ],
    authorName: "Sofia",
    voteCount: 3,
    commentCount: 1,
    assignee: null,
    createdAt: 1_798_000_000,
    ...extra,
  }) as Post;

test("every page is read once, even when new posts shift the list", async () => {
  const all = Array.from({ length: 230 }, (_, i) => post(230 - i));
  const seen: number[] = [];
  const posts = await collectPosts(
    async ({ limit, offset }) => {
      if (Number(offset) === 100) all.unshift(post(231));
      return all.slice(Number(offset), Number(offset) + Number(limit));
    },
    (count) => seen.push(count),
  );
  expect(posts.map((item) => item.id)).toEqual(Array.from({ length: 230 }, (_, i) => 230 - i));
  expect(seen).toEqual([100, 199, 230]);
});

test("a page that fails stops the export", async () => {
  const load = async ({ offset }: { offset: string }) => {
    if (offset === "100") throw new Error("Offline");
    return Array.from({ length: 100 }, (_, i) => post(i + 1));
  };
  await expect(collectPosts(load, () => {})).rejects.toThrow("Offline");
});

test("the file reads back with quotes, line breaks and formulas intact", () => {
  const rows = postRows(
    [
      post(7, { title: 'Say "hi", please\nnow' }),
      post(8, {
        title: "=HYPERLINK(1)",
        assignee: { id: 2, name: "Ava", avatarUrl: null },
      }),
    ],
    () => "Planned",
    "https://feedback.example.test",
  );
  const [headings, first, second] = parseCsv(csvText(rows));
  expect(headings?.slice(0, 3)).toEqual(["ID", "Title", "Description"]);
  expect(first).toEqual([
    "7",
    'Say "hi", please\nnow',
    "First line Second & third",
    "Ideas",
    "Planned",
    "Bug, Web",
    "Sofia",
    "3",
    "1",
    "",
    new Date(1_798_000_000_000).toISOString(),
    "https://feedback.example.test/post/7",
  ]);
  expect(second?.[1]).toBe("'=HYPERLINK(1)");
  expect(second?.[9]).toBe("Ava");
});
