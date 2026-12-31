export const BULK_LIMIT = 50;

export interface BulkFailure<T> {
  post: T;
  message: string;
}

export async function updateEach<T>(
  posts: T[],
  update: (post: T) => Promise<unknown>,
  onProgress: (done: number) => void,
): Promise<BulkFailure<T>[]> {
  const failures: BulkFailure<T>[] = [];
  for (const [index, post] of posts.entries()) {
    try {
      await update(post);
    } catch (error) {
      failures.push({
        post,
        message: error instanceof Error ? error.message : "Couldn't update this suggestion.",
      });
    }
    onProgress(index + 1);
  }
  return failures;
}

export const withTag = (tagIds: number[], tagId: number) => [...new Set([...tagIds, tagId])];

export const withoutTag = (tagIds: number[], tagId: number) => tagIds.filter((id) => id !== tagId);
