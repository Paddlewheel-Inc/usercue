import { type InfiniteData, keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";

const PAGE_SIZE = 50;

function visibleRows<T extends { id: number }>(data: InfiniteData<T[]>): T[] {
  const seen = new Set<number>();
  return data.pages.flatMap((page) =>
    page.slice(0, PAGE_SIZE).filter((row) => {
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    }),
  );
}

export function usePagedList<T extends { id: number }>(
  queryKey: readonly unknown[],
  load: (page: { limit: string; offset: string }) => Promise<T[]>,
  enabled = true,
) {
  return useInfiniteQuery({
    queryKey,
    enabled,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => load({ limit: String(PAGE_SIZE + 1), offset: String(pageParam) }),
    getNextPageParam: (last, _pages, offset) =>
      last.length > PAGE_SIZE ? offset + PAGE_SIZE : undefined,
    select: visibleRows<T>,
    placeholderData: keepPreviousData,
  });
}

export type CachedRows<T> = T[] | InfiniteData<T[]>;

export function mapRows<T>(rows: CachedRows<T> | undefined, update: (row: T) => T) {
  if (!rows) return rows;
  if (Array.isArray(rows)) return rows.map(update);
  return { ...rows, pages: rows.pages.map((page) => page.map(update)) };
}
