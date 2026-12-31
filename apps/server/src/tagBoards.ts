import { db } from "./db";
import { boardVisibleSql, type Viewer, viewerParams } from "./visibility";

export const tagFitsBoardSql = (tag: string, board: string) =>
  `(NOT EXISTS (SELECT 1 FROM tag_boards tb WHERE tb.tag_id = ${tag})
    OR EXISTS (SELECT 1 FROM tag_boards tb WHERE tb.tag_id = ${tag} AND tb.board_id = ${board}))`;

const fittingTags = db.query<{ id: number }>(
  `SELECT t.id FROM tags t WHERE ${tagFitsBoardSql("t.id", "$board::int")}`,
);
const allTags = db.query<{ id: number }>("SELECT id FROM tags");
const postTags = db.query<{ tag_id: number }>("SELECT tag_id FROM post_tags WHERE post_id = ?");
const visibleBoards = db.query<{ id: number }>(
  `SELECT b.id FROM boards b WHERE ${boardVisibleSql("b")}`,
);
const listTagBoards = db.query<{ tag_id: number; board_id: number }>(
  "SELECT tag_id, board_id FROM tag_boards ORDER BY tag_id, board_id",
);
const clearTagBoards = db.query("DELETE FROM tag_boards WHERE tag_id = ?");
const addTagBoard = db.query("INSERT INTO tag_boards (tag_id, board_id) VALUES (?, ?)");
const onlyOnBoard = db.query<{ name: string }>(
  `SELECT t.name FROM tags t JOIN tag_boards tb ON tb.tag_id = t.id JOIN boards b ON b.id = tb.board_id
   WHERE b.slug = ? AND (SELECT COUNT(*) FROM tag_boards o WHERE o.tag_id = t.id) = 1
   ORDER BY lower(t.name)`,
);

export async function tagIdsForBoard(board: number): Promise<Set<number>> {
  return new Set((await fittingTags.all({ board })).map((tag) => tag.id));
}

export async function tagsExist(tagIds: number[]): Promise<boolean> {
  const known = new Set((await allTags.all()).map((tag) => tag.id));
  return tagIds.every((id) => known.has(id));
}

export async function tagProblem(
  tagIds: number[],
  board: number,
  postId?: number,
): Promise<string | null> {
  if (!(await tagsExist(tagIds))) return "Unknown tag.";
  const allowed = await tagIdsForBoard(board);
  if (postId !== undefined) for (const row of await postTags.all(postId)) allowed.add(row.tag_id);
  return tagIds.every((id) => allowed.has(id)) ? null : "That tag isn't used on this board.";
}

export async function visibleBoardIds(viewer: Viewer): Promise<Set<number>> {
  return new Set((await visibleBoards.all(viewerParams(viewer))).map((board) => board.id));
}

export async function tagBoardMap(): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>();
  for (const row of await listTagBoards.all()) {
    map.set(row.tag_id, [...(map.get(row.tag_id) ?? []), row.board_id]);
  }
  return map;
}

export async function saveTagBoards(tagId: number, boardIds: number[]) {
  await clearTagBoards.run(tagId);
  for (const boardId of new Set(boardIds)) await addTagBoard.run(tagId, boardId);
}

export async function tagsOnlyOnBoard(slug: string): Promise<string[]> {
  return (await onlyOnBoard.all(slug)).map((tag) => tag.name);
}
