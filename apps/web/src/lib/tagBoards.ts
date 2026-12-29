export interface BoardTag {
  id: number;
  name: string;
  color: string;
  boardIds: number[];
}

export const tagFits = (tag: { boardIds: number[] }, boardId: number | undefined) =>
  boardId === undefined || tag.boardIds.length === 0 || tag.boardIds.includes(boardId);

export function strayTags(postTagIds: number[], tags: BoardTag[], boardId: number): BoardTag[] {
  return tags.filter((tag) => postTagIds.includes(tag.id) && !tagFits(tag, boardId));
}

export type TagChoice = "keep" | "remove" | number;

export function applyTagChoices(tagIds: number[], choices: Map<number, TagChoice>): number[] {
  const next = tagIds.flatMap((id) => {
    const choice = choices.get(id) ?? "keep";
    if (choice === "remove") return [];
    return [choice === "keep" ? id : choice];
  });
  return [...new Set(next)];
}
