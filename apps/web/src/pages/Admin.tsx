import type { IconChoice } from "@usercue/shared";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearch } from "wouter";
import { BulkActions } from "../components/BulkActions";
import { IconPreview } from "../components/CustomIcons";
import {
  Archive,
  ArrowUpRight,
  ChevronDown,
  Flag,
  Gear,
  Heart,
  Inbox,
  Lock,
  LogOut,
  Menu,
  Pen,
  Plus,
  Roadmap,
  Tasks,
  Trash,
} from "../components/icons";
import { LoadMore } from "../components/LoadMore";
import { MaintenanceBanner } from "../components/Maintenance";
import { NotificationBell } from "../components/NotificationBell";
import { PostDetail } from "../components/PostDetail";
import { PostRow } from "../components/PostRow";
import { Logo } from "../components/PublicLayout";
import { RequestFilters, RequestSort } from "../components/RequestFilters";
import { ThemeToggle } from "../components/ThemeToggle";
import { Avatar, Checkbox, Empty, RoleStack, useToast } from "../components/ui";
import { StatusIcon, StatusName, WorkflowGlyph } from "../components/WorkflowIcon";
import { type Filter, filterHref, filterQuery, isNarrowed, parseFilter } from "../lib/adminFilter";
import { api, type Post, unwrap } from "../lib/api";
import { BULK_LIMIT } from "../lib/bulkPosts";
import { useReportCount } from "../lib/communityQueries";
import { downloadCsv } from "../lib/csv";
import { useSiteLinks } from "../lib/customize";
import { collectPosts, postRows } from "../lib/exportPosts";
import {
  can,
  useAuth,
  useBoards,
  useCounts,
  useCreateBoard,
  useDeleteBoard,
  useDeleteView,
  useMe,
  usePost,
  usePostPages,
  useRenameBoard,
  useReorderBoards,
  useSavedViews,
} from "../lib/queries";
import { moveItem } from "../lib/reorder";
import { useApprovalCount } from "../lib/securityQueries";
import { usePageTitle } from "../lib/title";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { useWorkflow } from "../lib/workflow";
import { useTaskCounts } from "../lib/workQueries";

export type WorkArea = "tasks" | "reports";

const href = filterHref;

function hueFor(name: string): number {
  return [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
}

function SidebarLink({
  to,
  active,
  children,
  count,
  className = "",
}: {
  to: string;
  active: boolean;
  children: ReactNode;
  count?: number;
  className?: string;
}) {
  return (
    <Link
      href={to}
      className={`flex h-8 shrink-0 items-center gap-2.5 rounded-xl px-2.5 text-[13px] transition-colors ${className} ${
        active
          ? "bg-accent-soft font-medium text-accent-text"
          : "text-muted hover:bg-hover hover:text-fg"
      }`}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">{children}</span>
      {count !== undefined && (
        <span
          className={`w-7 shrink-0 text-right text-[11px] tabular-nums ${
            active ? "text-accent-text/70" : "text-faint"
          }`}
        >
          {count}
        </span>
      )}
    </Link>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <nav className="flex flex-col gap-0.5">
      <p className="px-2.5 pt-4 pb-1.5 text-[11px] font-medium text-faint">{title}</p>
      {children}
    </nav>
  );
}

function Sidebar({
  filter,
  settings = false,
  dashboard = false,
  work,
  open = false,
  onClose,
}: {
  filter: Filter;
  settings?: boolean;
  dashboard?: boolean;
  work?: WorkArea;
  open?: boolean;
  onClose?: () => void;
}) {
  const { data: me } = useMe();
  const { data: mine } = useTaskCounts({ person: "me", status: "open" });
  const moderator = can(me, "manage_posts");
  const { data: reportCount } = useReportCount(moderator);
  const { data: approvalCount } = useApprovalCount(Boolean(me?.user?.owner));
  const pendingApprovals = approvalCount?.pending ?? 0;
  const away = dashboard || settings || Boolean(work);
  const { data: boards = [] } = useBoards();
  const { statuses } = useWorkflow();
  const { data: counts } = useCounts(filter.board);
  const { logout } = useAuth();
  const toast = useToast();
  const [, navigate] = useLocation();
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined;
  const { data: views = [] } = useSavedViews();
  const activeQuery = filterQuery(filter);
  const activeView = views.find((view) => view.query === activeQuery);
  const allActive = !away && !filter.status && !activeView && !activeQuery;
  const archivedActive = !away && filter.archived === "only" && !activeView;

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose?.();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <aside
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a")) onClose?.();
      }}
      className={`${
        open ? "flex translate-x-0" : "hidden md:flex"
      } fixed inset-y-0 left-0 z-50 w-64 shrink-0 flex-col bg-surface shadow-[var(--shadow-lg)] transition-transform md:static md:z-auto md:translate-x-0 md:shadow-none`}
    >
      <Link href="/" aria-label="UserCue" className="flex h-14 shrink-0 items-center px-5">
        <Logo wordmark={false} />
      </Link>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-3 pb-3">
        <SidebarLink to="/admin" active={dashboard}>
          <Heart
            className={dashboard ? "text-accent" : "text-faint"}
            fill={dashboard ? "currentColor" : "none"}
            stroke={dashboard ? "none" : "currentColor"}
          />
          Overview
        </SidebarLink>

        <Section title="Work">
          <SidebarLink to="/admin/tasks" active={work === "tasks"} count={mine?.open ?? 0}>
            <Tasks className={work === "tasks" ? "text-accent" : "text-faint"} /> My tasks
          </SidebarLink>
          {moderator && (
            <SidebarLink
              to="/admin/reports"
              active={work === "reports"}
              count={reportCount?.open ?? 0}
            >
              <Flag className={work === "reports" ? "text-accent" : "text-faint"} /> Reports
            </SidebarLink>
          )}
        </Section>

        <Section title="The pile">
          <SidebarLink
            to={href({ ...filter, status: undefined, archived: undefined })}
            active={allActive}
            count={total}
          >
            <Inbox className={allActive ? "text-accent" : "text-faint"} /> All
          </SidebarLink>
          {statuses.map((item) => {
            const status = item.id;
            const n = counts?.[status] ?? 0;
            const on = !away && filter.status === status;
            return (
              <SidebarLink
                key={status}
                to={href({ ...filter, status, archived: undefined })}
                active={on}
                count={n}
              >
                <StatusIcon status={status} filled={n > 0} />
                {item.name}
              </SidebarLink>
            );
          })}
          <SidebarLink
            to={href({ ...filter, status: undefined, archived: "only" })}
            active={archivedActive}
          >
            <Archive className={archivedActive ? "text-accent" : "text-faint"} /> Archived
          </SidebarLink>
        </Section>

        <ViewsNav views={views} activeId={away ? undefined : activeView?.id} />

        <BoardsNav filter={filter} boards={boards} muted={away} />

        <StaffLinks />

        <Section title="The shop">
          <SidebarLink to="/roadmap" active={false}>
            <Roadmap className="text-faint" /> Roadmap
          </SidebarLink>
          {(can(me, "dashboard") ||
            can(me, "manage_settings") ||
            can(me, "manage_branding") ||
            can(me, "manage_posts") ||
            can(me, "manage_staff") ||
            can(me, "manage_users") ||
            can(me, "manage_roles")) && (
            <SidebarLink
              to={pendingApprovals > 0 ? "/admin/settings/security" : "/admin/settings"}
              active={settings}
              count={pendingApprovals > 0 ? pendingApprovals : undefined}
            >
              <Gear className={settings ? "text-accent" : "text-faint"} /> Settings
            </SidebarLink>
          )}
        </Section>
      </div>

      <div className="flex shrink-0 flex-col gap-1 p-3">
        <ThemeToggle
          labeled
          className="flex h-8 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13px] text-muted transition-colors hover:bg-hover hover:text-fg"
        />
        <div className="flex items-center gap-2 rounded-xl px-2 py-1.5">
          <Avatar name={me?.user?.name ?? "?"} src={me?.user?.avatarUrl} size="sm" />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{me?.user?.name}</span>
          {me?.user?.staff && <RoleStack roles={me.user.roles} size="xs" />}
          <NotificationBell placement="up" />
          <button
            type="button"
            className="inline-flex size-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-fg"
            aria-label="Sign out"
            onClick={() =>
              logout.mutate(undefined, {
                onSuccess: () => navigate("/"),
                onError: (cause) => toast({ message: cause.message, tone: "error" }),
              })
            }
          >
            <LogOut />
          </button>
        </div>
      </div>
    </aside>
  );
}

function StaffLinks() {
  const { data: links = [] } = useSiteLinks();
  const staff = links.filter((link) => link.placement === "staff");
  if (staff.length === 0) return null;
  return (
    <Section title="Links">
      {staff.map((link) => (
        <a
          key={link.id}
          href={link.url}
          target="_blank"
          rel="noreferrer"
          className="flex h-8 items-center gap-2.5 rounded-xl px-2.5 text-[13px] text-muted transition-colors hover:bg-hover hover:text-fg"
        >
          {link.icon ? (
            <IconPreview icon={link.icon} size={14} />
          ) : (
            <ArrowUpRight width={14} height={14} className="text-faint" />
          )}
          <span className="truncate">{link.label}</span>
        </a>
      ))}
    </Section>
  );
}

function ViewsNav({
  views,
  activeId,
}: {
  views: { id: number; name: string; query: string }[];
  activeId?: number;
}) {
  const remove = useDeleteView();
  const toast = useToast();
  if (views.length === 0) return null;

  return (
    <Section title="Views">
      {views.map((view) => (
        <div key={view.id} className="group relative">
          <SidebarLink
            to={`/admin/requests?${view.query}`}
            active={view.id === activeId}
            className="pr-8"
          >
            <span className="truncate">{view.name}</span>
          </SidebarLink>
          <button
            type="button"
            aria-label={`Delete ${view.name}`}
            disabled={remove.isPending}
            className="absolute top-1/2 right-1.5 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-faint pointer-fine:opacity-0 transition-opacity group-hover:opacity-100 hover:bg-rose-500/10 hover:text-rose-600 focus-visible:opacity-100"
            onClick={() => {
              if (confirm(`Delete the ${view.name} view?`))
                remove.mutate(view.id, {
                  onError: (error) => toast({ message: error.message, tone: "error" }),
                });
            }}
          >
            <Trash width={12} height={12} />
          </button>
        </div>
      ))}
    </Section>
  );
}

function BoardRow({
  board,
  active,
  href,
  canRename,
  onMoveUp,
  onMoveDown,
}: {
  board: { slug: string; name: string; icon?: string; visibility?: string };
  active: boolean;
  href: string;
  canRename: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const rename = useRenameBoard();
  const remove = useDeleteBoard();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(board.name);
  const done = useRef(false);

  function save() {
    if (done.current) return;
    done.current = true;
    const next = value.trim();
    setEditing(false);
    if (!next || next === board.name) {
      setValue(board.name);
      return;
    }
    rename.mutate(
      { slug: board.slug, name: next },
      {
        onError: (error) => {
          setValue(board.name);
          toast({ message: error.message, tone: "error" });
        },
      },
    );
  }

  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input
          className="input h-8"
          value={value}
          maxLength={40}
          autoFocus
          aria-label={`Rename ${board.name}`}
          onChange={(e) => setValue(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              done.current = true;
              setValue(board.name);
              setEditing(false);
            }
          }}
        />
      </form>
    );
  }

  return (
    <div className="group relative">
      <SidebarLink to={href} active={active} className={canRename ? "pr-8" : ""}>
        {board.icon ? (
          <WorkflowGlyph
            icon={board.icon as IconChoice}
            color={`hsl(${hueFor(board.name)} 45% 52%)`}
          />
        ) : (
          <span
            className="size-1.5 shrink-0 rounded-full"
            style={{ background: `hsl(${hueFor(board.name)} 45% 52%)` }}
          />
        )}
        <span className="truncate">{board.name}</span>
        {board.visibility && board.visibility !== "public" && (
          <span title="Private board" className="inline-flex shrink-0 text-faint">
            <Lock width={11} height={11} />
            <span className="sr-only">Private board</span>
          </span>
        )}
      </SidebarLink>
      {canRename && (
        <div
          className={`absolute top-1/2 right-1.5 flex -translate-y-1/2 rounded-full transition-opacity focus-within:opacity-100 ${
            active
              ? "text-accent-text/70"
              : "text-faint pointer-fine:opacity-0 group-hover:opacity-100"
          }`}
        >
          {[
            { label: `Move ${board.name} up`, move: onMoveUp, icon: "rotate-180" },
            { label: `Move ${board.name} down`, move: onMoveDown, icon: "" },
          ].map(({ label, move, icon }) => (
            <button
              key={label}
              type="button"
              aria-label={label}
              className="inline-flex h-6 w-4 items-center justify-center rounded-full hover:bg-hover hover:text-fg disabled:opacity-30"
              disabled={!move}
              onClick={move}
            >
              <ChevronDown width={12} height={12} className={icon} />
            </button>
          ))}
          <button
            type="button"
            aria-label={`Rename ${board.name}`}
            className="inline-flex size-6 items-center justify-center rounded-full hover:bg-hover hover:text-fg"
            onClick={() => {
              done.current = false;
              setValue(board.name);
              setEditing(true);
            }}
          >
            <Pen width={12} height={12} />
          </button>
          <button
            type="button"
            aria-label={`Delete ${board.name}`}
            className="inline-flex size-6 items-center justify-center rounded-full hover:bg-rose-500/10 hover:text-rose-600"
            disabled={remove.isPending}
            onClick={() => {
              if (confirm(`Delete the ${board.name} board and all its requests?`))
                remove.mutate(board.slug, {
                  onError: (error) => toast({ message: error.message, tone: "error" }),
                });
            }}
          >
            <Trash width={12} height={12} />
          </button>
        </div>
      )}
    </div>
  );
}

function BoardsNav({
  filter,
  boards,
  muted = false,
}: {
  filter: Filter;
  boards: { id: number; slug: string; name: string; icon?: string; visibility?: string }[];
  muted?: boolean;
}) {
  const { data: me } = useMe();
  const create = useCreateBoard();
  const reorder = useReorderBoards();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const allowCreate = can(me, "manage_boards");

  function move(index: number, delta: number) {
    if (reorder.isPending || !boards[index + delta]) return undefined;
    return () =>
      moveItem(boards, index, delta, (ids) =>
        reorder.mutate(ids, {
          onError: (error) => toast({ message: error.message, tone: "error" }),
        }),
      );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(name, {
      onSuccess: () => {
        setName("");
        setAdding(false);
      },
      onError: (error) => toast({ message: error.message, tone: "error" }),
    });
  }

  return (
    <Section title="Boards">
      {boards.map((b, index) => (
        <BoardRow
          key={b.slug}
          board={b}
          active={!muted && filter.board === b.slug}
          href={href({ ...filter, board: b.slug })}
          canRename={allowCreate}
          onMoveUp={move(index, -1)}
          onMoveDown={move(index, 1)}
        />
      ))}
      {allowCreate && adding ? (
        <form onSubmit={submit} className="px-1 pt-1">
          <input
            className="input h-8"
            aria-label="New board name"
            placeholder="Board name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            autoFocus
            required
            onBlur={() => {
              if (!name.trim()) setAdding(false);
            }}
          />
        </form>
      ) : allowCreate ? (
        <button
          type="button"
          className="flex h-8 w-full items-center gap-2.5 rounded-xl px-2.5 text-[13px] text-muted transition-colors hover:bg-hover hover:text-fg"
          onClick={() => setAdding(true)}
        >
          <Plus className="text-faint" /> New board
        </button>
      ) : null}
    </Section>
  );
}

function RequestList({ filter, selected }: { filter: Filter; selected?: number }) {
  const [, navigate] = useLocation();
  const q = useDebouncedValue(filter.q?.trim() ?? "", 250);
  const query = { ...filter, sort: filter.sort ?? "new", q: q || undefined };
  const page = usePostPages(query);
  const { data: me } = useMe();
  const canEdit = can(me, "manage_posts");
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Post[]>([]);
  const { data: posts, isLoading } = page;
  const { data: counts } = useCounts(filter.board);
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined;
  const shown = isNarrowed(filter)
    ? posts && `${posts.length}${page.hasNextPage ? "+" : ""}`
    : filter.status
      ? counts?.[filter.status]
      : total;

  const filterKey = filterQuery(filter);

  useEffect(() => {
    setPicked([]);
  }, [filterKey]);

  function change(patch: Partial<Filter>) {
    navigate(href({ ...filter, ...patch }, selected), { replace: true });
  }

  return (
    <section
      className={`w-full min-w-0 shrink-0 flex-col md:flex md:w-96 ${selected ? "hidden" : "flex"}`}
    >
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 px-5">
        <h2 className="flex items-baseline gap-2 text-[15px] font-semibold tracking-tight">
          {filter.status ? (
            <StatusName status={filter.status} />
          ) : filter.archived === "only" ? (
            "Archived"
          ) : (
            "Requests"
          )}
          {shown !== undefined && (
            <span className="text-[13px] font-medium text-faint tabular-nums">{shown}</span>
          )}
        </h2>
        <RequestSort filter={filter} onChange={change} />
      </header>
      <div className="max-h-[55dvh] shrink-0 overflow-y-auto px-4 pb-3">
        <RequestFilters filter={filter} onChange={change} />
      </div>
      {(canEdit || can(me, "change_post_status")) && (
        <div className="flex shrink-0 items-center gap-1 px-4 pb-2">
          <button
            type="button"
            className="btn-quiet h-7 px-2.5"
            aria-pressed={selecting}
            disabled={!selecting && !posts?.length}
            onClick={() => {
              setSelecting(!selecting);
              setPicked([]);
            }}
          >
            {selecting ? "Done" : "Select"}
          </button>
          {selecting ? (
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              onClick={() => setPicked(picked.length ? [] : (posts ?? []).slice(0, BULK_LIMIT))}
            >
              {picked.length ? "Clear" : "Select all"}
            </button>
          ) : (
            canEdit && <ExportButton filter={query} disabled={!posts?.length} />
          )}
        </div>
      )}
      {selecting && <BulkActions picked={picked} onPick={setPicked} />}
      <div className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 pb-4">
        {posts?.map((post, i) => {
          const row = (
            <PostRow
              key={post.id}
              post={post}
              href={href(filter, post.id)}
              active={post.id === selected}
              compact
              index={i}
            />
          );
          if (!selecting) return row;
          const on = picked.some((item) => item.id === post.id);
          return (
            <div key={post.id} className="flex items-center gap-1 pl-1.5">
              <Checkbox
                checked={on}
                disabled={!on && picked.length >= BULK_LIMIT}
                onChange={() =>
                  setPicked(on ? picked.filter((item) => item.id !== post.id) : [...picked, post])
                }
              >
                <span className="sr-only">Select {post.title}</span>
              </Checkbox>
              <div className="min-w-0 flex-1">{row}</div>
            </div>
          );
        })}
        <LoadMore page={page} />
        {!isLoading && posts?.length === 0 && <Empty title="No requests" />}
      </div>
    </section>
  );
}

function ExportButton({ filter, disabled }: { filter: Filter; disabled: boolean }) {
  const { all } = useWorkflow();
  const toast = useToast();
  const [count, setCount] = useState<number | null>(null);

  async function save() {
    setCount(0);
    try {
      const posts = await collectPosts(
        (page) => unwrap(api.posts.$get({ query: { ...filter, ...page, sort: "new" } })),
        setCount,
      );
      const statusName = (id: string) => all.find((status) => status.id === id)?.name ?? id;
      downloadCsv("suggestions.csv", postRows(posts, statusName, window.location.origin));
    } catch (error) {
      toast({
        message: error instanceof Error ? error.message : "Couldn't export the suggestions.",
        tone: "error",
      });
    } finally {
      setCount(null);
    }
  }

  return (
    <button
      type="button"
      className="btn-quiet h-7 px-2.5"
      disabled={disabled || count !== null}
      onClick={save}
    >
      {count === null ? "Export CSV" : `Exporting ${count}…`}
    </button>
  );
}

export function AdminShell({
  children,
  settings = false,
  dashboard = false,
  work,
}: {
  children: ReactNode;
  settings?: boolean;
  dashboard?: boolean;
  work?: WorkArea;
}) {
  const filter = parseFilter(useSearch());
  const [location] = useLocation();
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    setNavOpen(false);
  }, [location]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg">
      <MaintenanceBanner />
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4 md:hidden">
        <button
          type="button"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-hover hover:text-fg"
          aria-label="Open navigation"
          aria-expanded={navOpen}
          onClick={() => setNavOpen(true)}
        >
          <Menu />
        </button>
        <Link href="/" className="flex items-center">
          <Logo compact wordmark={false} />
        </Link>
      </header>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {navOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px] md:hidden"
            onClick={() => setNavOpen(false)}
          />
        )}
        <Sidebar
          filter={filter}
          settings={settings}
          dashboard={dashboard}
          work={work}
          open={navOpen}
          onClose={() => setNavOpen(false)}
        />
        {children}
      </div>
    </div>
  );
}

export function Admin() {
  const params = useParams<{ id?: string }>();
  const filter = parseFilter(useSearch());
  const [, navigate] = useLocation();
  const selected = params.id ? Number(params.id) : undefined;
  const { statuses } = useWorkflow();
  const { data: post, isLoading } = usePost(selected);
  const list = filter.status
    ? (statuses.find((item) => item.id === filter.status)?.name ?? filter.status)
    : filter.archived === "only"
      ? "Archived"
      : "Requests";
  usePageTitle(
    selected && isLoading
      ? null
      : [selected !== undefined && (post?.title ?? "Post not found"), list],
  );

  return (
    <AdminShell>
      <RequestList filter={filter} selected={selected} />
      <section
        className={`min-w-0 flex-1 overflow-y-auto ${selected ? "block" : "hidden md:block"}`}
      >
        {selected ? (
          <div className="mx-auto max-w-3xl px-5 py-7 sm:px-8 sm:py-10">
            <Link
              href={href(filter)}
              className="mb-4 inline-block text-muted hover:text-fg md:hidden"
            >
              ← Back
            </Link>
            <PostDetail key={selected} id={selected} onDeleted={() => navigate(href(filter))} />
          </div>
        ) : (
          <div className="flex h-full items-center justify-center">
            <Empty title="Select a request">
              Pick something from the list to triage, reply, or ship it.
            </Empty>
          </div>
        )}
      </section>
    </AdminShell>
  );
}
