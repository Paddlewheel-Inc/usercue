export interface Page {
  limit: number;
  offset: number;
}

export interface PaginateOptions {
  pageSize?: number;
  offset?: number;
}

export async function* paginate<T>(
  fetchPage: (page: Page) => Promise<T[]>,
  options: PaginateOptions = {},
): AsyncGenerator<T, void, undefined> {
  const pageSize = options.pageSize ?? 50;
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new RangeError("pageSize must be a whole number above zero.");
  }
  let offset = options.offset ?? 0;
  while (true) {
    const items = await fetchPage({ limit: pageSize, offset });
    yield* items;
    if (items.length < pageSize) return;
    offset += items.length;
  }
}
