interface PageControls {
  hasNextPage: boolean;
  isFetching: boolean;
  isError: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<unknown>;
  refetch: () => Promise<unknown>;
}

export function LoadMore({ page }: { page: PageControls }) {
  if (!page.hasNextPage && !page.isError) return null;
  const retry = page.isError && !page.isFetchNextPageError;
  return (
    <div className="flex shrink-0 flex-col items-center gap-1 py-2">
      {page.isError && (
        <p role="alert" className="text-xs text-muted">
          Couldn’t load results.
        </p>
      )}
      <button
        type="button"
        className="btn-ghost"
        disabled={page.isFetching}
        onClick={() => void (retry ? page.refetch() : page.fetchNextPage())}
      >
        {page.isFetching ? "Loading…" : page.isError ? "Try again" : "Load more"}
      </button>
    </div>
  );
}
