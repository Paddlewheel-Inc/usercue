import { type IconChoice, isDateOnly, SORTS, type Sort, STAFF_SORTS } from "@usercue/shared";
import { useEffect, useState } from "react";
import { Link, useLocation, useParams, useSearch } from "wouter";
import { BoardGuidelines } from "../components/BoardGuidelines";
import { FollowBoardButton } from "../components/FollowButton";
import { Lock, Search } from "../components/icons";
import { LoadMore } from "../components/LoadMore";
import { NewAccountNote } from "../components/NewAccountNote";
import { type ExtraFilters, PostFilterExtras } from "../components/PostFilterExtras";
import { PostForm } from "../components/PostForm";
import { PostRow } from "../components/PostRow";
import { RecapReady } from "../components/RecapCover";
import { Empty } from "../components/ui";
import { VisitorGuide } from "../components/VisitorGuide";
import { VoteBudget } from "../components/VoteBudget";
import { WorkflowGlyph } from "../components/WorkflowIcon";
import { useBoards, useCounts, useMe, usePostPages } from "../lib/queries";
import { usePageTitle } from "../lib/title";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { useWorkflow } from "../lib/workflow";

const SORT_OPTIONS: { value: Sort; label: string }[] = [
  { value: "top", label: "Top" },
  { value: "new", label: "New" },
  { value: "trending", label: "Trending" },
  { value: "discussed", label: "Discussed" },
];

const EXTRA_KEYS = [
  "tag",
  "tagMode",
  "author",
  "createdAfter",
  "createdBefore",
  "minVotes",
] as const;
const NO_EXTRAS = Object.fromEntries(EXTRA_KEYS.map((key) => [key, undefined]));

function readExtras(params: URLSearchParams): ExtraFilters {
  const read = (key: string) => params.get(key)?.trim() || undefined;
  const date = (key: string) => {
    const value = read(key);
    return value && isDateOnly(value) ? value : undefined;
  };
  const tag = read("tag");
  const minVotes = read("minVotes");
  return {
    tag: tag && /^\d+(,\d+){0,7}$/.test(tag) ? tag : undefined,
    tagMode: params.get("tagMode") === "all" ? "all" : undefined,
    author: read("author")?.slice(0, 60),
    createdAfter: date("createdAfter"),
    createdBefore: date("createdBefore"),
    minVotes: minVotes && /^\d{1,6}$/.test(minVotes) ? minVotes : undefined,
  };
}

export function feedbackSearch(current: string, patch: Record<string, string | undefined>) {
  const next = new URLSearchParams(current);
  next.delete("new");
  next.delete("error");
  for (const [key, value] of Object.entries(patch)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  if (next.get("sort") === "top") next.delete("sort");
  return next.toString();
}

function readSort(value: string | null): Sort {
  const sort = SORTS.find((item) => item === value);
  return sort && !STAFF_SORTS.includes(sort) ? sort : "top";
}

export function Feedback() {
  const { statuses } = useWorkflow();
  const params = useParams<{ board?: string }>();
  const { data: boards = [], isPending: boardsPending } = useBoards();
  const { data: me } = useMe();
  const [location, navigate] = useLocation();
  const rawSearch = useSearch();
  const query = new URLSearchParams(rawSearch);
  const sort = readSort(query.get("sort"));
  const status = query.get("status")?.slice(0, 80) || undefined;
  const extras = readExtras(query);
  const q = query.get("q")?.trim() ?? "";
  const [search, setSearch] = useState(q);
  const typed = useDebouncedValue(search.trim(), 250);
  const extraCount = [
    extras.tag,
    extras.author,
    extras.createdAfter,
    extras.createdBefore,
    extras.minVotes,
  ].filter(Boolean).length;
  const [showExtras, setShowExtras] = useState(extraCount > 0);

  const compose = query.has("new");
  const board = params.board ?? query.get("board") ?? boards[0]?.slug;
  const current = boards.find((item) => item.slug === board);
  usePageTitle([q && `Search: ${q}`, current && current.slug !== boards[0]?.slug && current.name]);
  const boardKnown = board !== undefined || !boardsPending;

  function update(patch: Record<string, string | undefined>) {
    const text = feedbackSearch(rawSearch, patch);
    navigate(`${location}${text ? `?${text}` : ""}`, { replace: true });
  }

  useEffect(() => {
    if (typed !== q) update({ q: typed || undefined });
  }, [typed]);

  useEffect(() => {
    if (q !== typed) setSearch(q);
  }, [q]);

  const setStatus = (value: string | undefined) => update({ status: value });
  const setSort = (value: Sort) => update({ sort: value });
  const setExtras = (patch: Partial<ExtraFilters>) => update(patch);
  const clearExtras = () => update(NO_EXTRAS);
  const filtered = Boolean(q || status || extraCount);
  const clearFilters = () => update({ ...NO_EXTRAS, status: undefined, q: undefined });
  const { data: counts } = useCounts(board, boardKnown);
  const page = usePostPages(
    {
      board,
      status,
      sort,
      q: q || undefined,
      ...extras,
    },
    boardKnown,
  );

  const { data: posts, isLoading } = page;
  return (
    <div className="flex flex-col gap-6">
      <NewAccountNote />
      <RecapReady />
      <VisitorGuide />
      {current?.guidelines && <BoardGuidelines markdown={current.guidelines} />}
      {board && <PostForm board={board} defaultOpen={compose} />}

      <div className="flex flex-col gap-3">
        {boards.length > 1 && (
          <nav className="flex flex-wrap gap-1">
            {boards.map((b) => (
              <Link
                key={b.slug}
                href={`/board/${b.slug}`}
                className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors ${
                  b.slug === board
                    ? "bg-surface font-medium text-fg shadow-[var(--shadow)]"
                    : "text-muted hover:bg-hover/70 hover:text-fg"
                }`}
              >
                {b.icon && (
                  <WorkflowGlyph icon={b.icon as IconChoice} color="currentColor" size={13} />
                )}
                {b.name}
                {b.visibility !== "public" && (
                  <span title="Private board" className="inline-flex text-faint">
                    <Lock width={11} height={11} />
                    <span className="sr-only">Private board</span>
                  </span>
                )}
              </Link>
            ))}
          </nav>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <Filter active={!status} onClick={() => setStatus(undefined)}>
            All
          </Filter>
          {statuses.map((item) => {
            const s = item.id;
            return (
              <Filter
                key={s}
                active={status === s}
                onClick={() => setStatus(status === s ? undefined : s)}
                count={counts?.[s]}
              >
                {item.name}
              </Filter>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-52 flex-1">
            <Search className="absolute top-1/2 left-3.5 -translate-y-1/2 text-faint" />
            <input
              className="input pl-9"
              placeholder="Search"
              aria-label="Search posts"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex rounded-full bg-hover/80 p-0.5">
            {SORT_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={sort === o.value}
                onClick={() => setSort(o.value)}
                className={`h-8 rounded-full px-3.5 text-[13px] transition-colors ${
                  sort === o.value ? "bg-surface text-fg" : "text-muted hover:text-fg"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-expanded={showExtras}
            onClick={() => setShowExtras((open) => !open)}
            className={`inline-flex h-7 items-center rounded-full px-3 text-[13px] transition-colors ${
              extraCount ? "bg-accent text-white" : "text-muted hover:bg-hover hover:text-fg"
            }`}
          >
            Filters{extraCount ? ` · ${extraCount}` : ""}
          </button>
          {extraCount > 0 && (
            <button
              type="button"
              onClick={clearExtras}
              className="text-[13px] text-muted hover:text-fg"
            >
              Clear
            </button>
          )}
          {me?.user && current && (
            <span className="ml-auto">
              <FollowBoardButton board={current} />
            </span>
          )}
        </div>
        {showExtras && (
          <PostFilterExtras filter={extras} onChange={setExtras} board={board} authorAsText />
        )}
        <VoteBudget />
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        {posts?.map((post, i) => (
          <PostRow key={post.id} post={post} href={`/post/${post.id}`} index={i} />
        ))}
        <LoadMore page={page} />
        {!isLoading &&
          posts?.length === 0 &&
          (filtered ? (
            <Empty title="No matches">
              Try a different search or filter.{" "}
              <button
                type="button"
                onClick={clearFilters}
                className="font-medium text-fg underline-offset-2 hover:underline"
              >
                Clear filters
              </button>
            </Empty>
          ) : (
            <Empty title="Nothing here yet">Be the first to share an idea.</Empty>
          ))}
      </div>
    </div>
  );
}

function Filter({
  active,
  count,
  onClick,
  children,
}: {
  active: boolean;
  count?: number;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-7 items-center rounded-full px-3 text-[13px] transition-colors ${
        active ? "bg-accent text-white" : "text-muted hover:bg-hover hover:text-fg"
      }`}
    >
      {children}
      {count ? (
        <span className={`ml-1 ${active ? "text-white/70" : "text-faint"}`}>{count}</span>
      ) : null}
    </button>
  );
}
