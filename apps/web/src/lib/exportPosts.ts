import { stripHtml } from "@usercue/shared";
import type { Post } from "./api";

const PAGE = 100;

const HEADINGS = [
  "ID",
  "Title",
  "Description",
  "Board",
  "Status",
  "Tags",
  "Author",
  "Votes",
  "Comments",
  "Assignee",
  "Created",
  "Link",
];

export async function collectPosts(
  load: (page: { limit: string; offset: string }) => Promise<Post[]>,
  onProgress: (count: number) => void,
): Promise<Post[]> {
  const found = new Map<number, Post>();
  for (let offset = 0; ; offset += PAGE) {
    const posts = await load({ limit: String(PAGE), offset: String(offset) });
    for (const post of posts) found.set(post.id, post);
    onProgress(found.size);
    if (posts.length < PAGE) return [...found.values()];
  }
}

export function postRows(
  posts: Post[],
  statusName: (id: string) => string,
  origin: string,
): string[][] {
  return [
    HEADINGS,
    ...posts.map((post) => [
      String(post.id),
      post.title,
      stripHtml(post.body),
      post.boardName,
      statusName(post.status),
      post.tags.map((tag) => tag.name).join(", "),
      post.authorName,
      String(post.voteCount),
      String(post.commentCount),
      post.assignee?.name ?? "",
      new Date(Number(post.createdAt) * 1000).toISOString(),
      `${origin}/post/${post.id}`,
    ]),
  ];
}
