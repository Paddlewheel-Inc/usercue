import {
  CHANGELOG_LIMITS,
  CHANGELOG_REACTIONS,
  CHANGELOG_SECTIONS,
  type ChangelogPublicationStatus,
  type ChangelogReaction,
  isEmptyHtml,
  LIMITS,
  markdownToHtml,
} from "@usercue/shared";
import { type FormEvent, type ReactNode, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearch } from "wouter";
import { BotBadge } from "../components/BotBadge";
import { ChangelogCalendar } from "../components/ChangelogCalendar";
import { Editor, SuggestionPicker } from "../components/Editor";
import {
  ChevronLeft,
  Close,
  Comment,
  Hash,
  Pencil,
  Plus,
  Search,
  Trash,
} from "../components/icons";
import { OAuthButtons } from "../components/OAuthButtons";
import { PostLink, RichText } from "../components/RichText";
import { Select } from "../components/Select";
import { SubscribeForm } from "../components/SubscribeForm";
import {
  Avatar,
  Empty,
  ErrorText,
  LoadError,
  PeopleCard,
  RoleStack,
  useHoverCard,
} from "../components/ui";
import { useCommentAnchor } from "../lib/anchor";
import {
  type ChangelogComment,
  type ChangelogEntry,
  isGone,
  UPLOAD_FAILED,
  uploadImage,
} from "../lib/api";
import { matchesUpdate, readSection } from "../lib/changelogSearch";
import { dateTimeLabel, longDate, timeAgo } from "../lib/format";
import {
  type ChangelogDraft,
  can,
  useAddChangelogComment,
  useAiChangelog,
  useAuthMethods,
  useChangelog,
  useChangelogEntry,
  useChangelogPeople,
  useChangelogReaction,
  useCreateChangelogEntry,
  useDeleteChangelogComment,
  useDeleteChangelogEntry,
  useMe,
  useUpdateChangelogEntry,
} from "../lib/queries";
import { usePageTitle } from "../lib/title";

export function Changelog() {
  const params = useParams<{ id?: string }>();
  const id = params.id ? Number(params.id) : undefined;
  const valid = id !== undefined && Number.isInteger(id) && id > 0;
  if (params.id && !valid) return <NotFoundEntry />;
  if (valid && id !== undefined) return <EntryPage id={id} />;
  return <ChangelogList />;
}

function NotFoundEntry() {
  usePageTitle(["Update not found"]);
  return <Empty title="Update not found" />;
}

function ChangelogList() {
  const { data: me } = useMe();
  const staff = Boolean(me?.user?.staff && !me.user.suspended);
  const { data, isLoading, isError } = useChangelog(Boolean(me?.changelogEnabled || staff), staff);
  const [composing, setComposing] = useState(false);
  const [location, navigate] = useLocation();
  const query = new URLSearchParams(useSearch());
  const calendar = query.get("view") === "calendar";
  const search = query.get("q") ?? "";
  const section = readSection(query.get("type"));
  const [view, setView] = useState<ChangelogPublicationStatus>("published");
  const available = Boolean(me?.changelogEnabled || staff);
  usePageTitle([available ? "Changelog" : "Changelog isn't available"]);
  const listed = (data?.entries ?? []).filter(
    (entry) => entry.publicationStatus === (staff ? view : "published"),
  );
  const entries = listed.filter((entry) => matchesUpdate(entry, search, section));

  function show(patch: { q?: string; type?: string; view?: string }) {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(patch)) if (value) next.set(key, value);
    const text = next.toString();
    navigate(`${location}${text ? `?${text}` : ""}`, { replace: true });
  }

  if (!me?.changelogEnabled && !staff) {
    return <Empty title="Changelog isn't available" />;
  }
  if (isError && !data) return <Empty title="Couldn't load the changelog" />;

  const hidden = data ? !data.enabled && staff : !me?.changelogEnabled && staff;

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-12">
      <header className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Changelog</h1>
            <p className="mt-1 text-muted">What the team shipped.</p>
          </div>
          {staff && can(me, "manage_posts") && !composing && (
            <button type="button" className="btn-primary" onClick={() => setComposing(true)}>
              <Plus /> New
            </button>
          )}
        </div>
        {data?.subscriptions && <SubscribeForm />}
        {hidden && (
          <p className="rounded-2xl bg-hover/70 px-4 py-3 text-[13px] leading-5 text-muted">
            These updates are visible to staff.
            {can(me, "manage_settings") && (
              <>
                {" "}
                <Link href="/admin/settings" className="font-medium text-fg">
                  Publish the changelog in Settings
                </Link>{" "}
                when you want everyone to see them.
              </>
            )}
          </p>
        )}
        <div className="flex w-fit rounded-full bg-hover/80 p-0.5">
          {[
            { label: "History", on: !calendar, view: undefined },
            { label: "Calendar", on: calendar, view: "calendar" },
          ].map((item) => (
            <button
              key={item.label}
              type="button"
              aria-pressed={item.on}
              onClick={() => show({ view: item.view })}
              className={`h-8 rounded-full px-3.5 text-[13px] transition-colors ${
                item.on ? "bg-surface text-fg" : "text-muted hover:text-fg"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        {staff && !calendar && (
          <nav className="flex flex-wrap gap-1" aria-label="Changelog publication status">
            {(["published", "draft", "scheduled"] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={view === item}
                onClick={() => setView(item)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] transition-colors ${view === item ? "bg-surface font-medium text-fg shadow-(--shadow)" : "text-muted hover:bg-hover hover:text-fg"}`}
              >
                {item === "draft" ? "Drafts" : item === "scheduled" ? "Scheduled" : "Published"}
                <span className="text-[11px] text-faint tabular-nums">
                  {data?.entries.filter((entry) => entry.publicationStatus === item).length ?? 0}
                </span>
              </button>
            ))}
          </nav>
        )}
        {!calendar && listed.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1">
              <Search className="absolute top-1/2 left-3.5 -translate-y-1/2 text-faint" />
              <input
                className="input pl-9"
                placeholder="Search updates"
                aria-label="Search updates"
                value={search}
                onChange={(e) => show({ q: e.target.value, type: section?.toLowerCase() })}
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {CHANGELOG_SECTIONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={section === item}
                  onClick={() =>
                    show({ q: search, type: section === item ? undefined : item.toLowerCase() })
                  }
                  className={`h-8 rounded-full px-3 text-[13px] transition-colors ${
                    section === item
                      ? "bg-accent-soft text-accent-text"
                      : "text-muted hover:bg-hover hover:text-fg"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        )}
        {composing && <EntryForm onDone={() => setComposing(false)} />}
      </header>

      {isLoading || !data ? null : calendar ? (
        <ChangelogCalendar
          entries={data.entries.filter((entry) => entry.publicationStatus !== "draft")}
        />
      ) : entries.length === 0 && listed.length > 0 ? (
        <Empty title="No matches">
          Try a different search or type.{" "}
          <button
            type="button"
            onClick={() => show({})}
            className="font-medium text-fg underline-offset-2 hover:underline"
          >
            Clear search
          </button>
        </Empty>
      ) : entries.length === 0 ? (
        <Empty
          title={
            staff && view === "draft"
              ? "No drafts yet"
              : staff && view === "scheduled"
                ? "No scheduled updates"
                : "No updates yet"
          }
        />
      ) : (
        <ol className="flex flex-col gap-16">
          {entries.map((entry) => (
            <li key={entry.id}>
              <FeedEntry entry={entry} staff={staff} commentsEnabled={data.commentsEnabled} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function FeedEntry({
  entry,
  staff,
  commentsEnabled,
}: {
  entry: ChangelogEntry;
  staff: boolean;
  commentsEnabled: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const update = useUpdateChangelogEntry(entry.id);
  const remove = useDeleteChangelogEntry(entry.id);

  if (editing) {
    return (
      <EntryForm
        entry={entry}
        pending={update.isPending}
        error={update.error}
        onDone={() => setEditing(false)}
        onSubmit={(body) => update.mutate(body, { onSuccess: () => setEditing(false) })}
      />
    );
  }

  return (
    <PublishedEntry
      entry={entry}
      staff={staff}
      titleHref={`/changelog/${entry.id}`}
      onEdit={() => setEditing(true)}
      onDelete={() => {
        if (confirm("Delete this update and its comments?")) remove.mutate();
      }}
      deleting={remove.isPending}
      deleteError={remove.error}
    >
      {commentsEnabled && entry.publicationStatus === "published" && (
        <Link
          href={`/changelog/${entry.id}#comments`}
          className="mt-4 inline-flex w-fit items-center gap-1.5 text-[13px] text-muted transition-colors hover:text-fg"
        >
          <Comment width={13} height={13} />
          {entry.commentCount === 1 ? "1 comment" : `${entry.commentCount} comments`}
        </Link>
      )}
    </PublishedEntry>
  );
}

function EntryPage({ id }: { id: number }) {
  const { data: me } = useMe();
  const staff = Boolean(me?.user?.staff && !me.user.suspended);
  const { data, isLoading, error, isFetching, refetch } = useChangelogEntry(
    me?.changelogEnabled || staff ? id : undefined,
    staff,
  );
  const failed = !data && error !== null && !isGone(error);
  const update = useUpdateChangelogEntry(id);
  const remove = useDeleteChangelogEntry(id);
  const [, navigate] = useLocation();
  const [editing, setEditing] = useState(false);
  useCommentAnchor(Boolean(data));
  const available = Boolean(me?.changelogEnabled || staff);
  usePageTitle(
    !available
      ? ["Changelog isn't available"]
      : isLoading
        ? null
        : [
            failed
              ? "Couldn't load this update"
              : data && !isGone(error)
                ? data.title || "Untitled update"
                : "Update not found",
          ],
  );

  if (!available) return <Empty title="Changelog isn't available" />;
  if (isLoading) return null;
  if (failed) {
    return (
      <LoadError
        title="Couldn't load this update"
        retrying={isFetching}
        onRetry={() => refetch()}
      />
    );
  }
  if (!data || isGone(error)) return <Empty title="Update not found" />;

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-10">
      <Link
        href="/changelog"
        className="inline-flex h-7 w-fit items-center gap-1 rounded-full px-2.5 text-muted transition-colors hover:bg-hover hover:text-fg"
      >
        <ChevronLeft /> Changelog
      </Link>

      {editing ? (
        <EntryForm
          entry={data}
          pending={update.isPending}
          error={update.error}
          onDone={() => setEditing(false)}
          onSubmit={(body) => update.mutate(body, { onSuccess: () => setEditing(false) })}
        />
      ) : (
        <PublishedEntry
          entry={data}
          staff={staff}
          heading="h1"
          onEdit={() => setEditing(true)}
          onDelete={() => {
            if (confirm("Delete this update and its comments?")) {
              remove.mutate(undefined, { onSuccess: () => navigate("/changelog") });
            }
          }}
          deleting={remove.isPending}
          deleteError={remove.error}
        >
          {data.reactionsEnabled && data.publicationStatus === "published" && (
            <div className="mt-5">
              <Reactions id={id} reactions={data.reactions} />
            </div>
          )}
        </PublishedEntry>
      )}

      {data.commentsEnabled && data.publicationStatus === "published" && (
        <div className={editing ? undefined : "sm:pl-[calc(9.5rem+3rem)]"}>
          <Comments id={id} comments={data.comments} />
        </div>
      )}
    </div>
  );
}

function PublishedEntry({
  entry,
  staff,
  titleHref,
  heading = "h2",
  onEdit,
  onDelete,
  deleting,
  deleteError,
  children,
}: {
  entry: ChangelogEntry;
  staff: boolean;
  titleHref?: string;
  heading?: "h1" | "h2";
  onEdit: () => void;
  onDelete: () => void;
  deleting: boolean;
  deleteError: Error | null;
  children?: ReactNode;
}) {
  const Title = heading;
  const { data: me } = useMe();
  const editor = staff && can(me, "manage_posts");
  return (
    <article className="grid grid-cols-1 gap-3 sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:gap-x-12">
      <div className="flex flex-col gap-1 text-[13px] leading-6 text-muted sm:pt-1">
        {entry.publicationStatus !== "published" && (
          <span className="w-fit rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent-text">
            {entry.publicationStatus === "draft" ? "Draft · staff only" : "Scheduled · staff only"}
          </span>
        )}
        <time dateTime={new Date((entry.publishedAt ?? entry.createdAt) * 1000).toISOString()}>
          {entry.publicationStatus === "scheduled" && entry.publishedAt !== null
            ? dateTimeLabel(entry.publishedAt)
            : longDate(entry.publishedAt ?? entry.createdAt)}
        </time>
      </div>
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-4">
          <Title
            className={
              heading === "h1"
                ? "text-[22px] leading-7 font-semibold tracking-tight wrap-anywhere"
                : "text-[18px] leading-7 font-semibold tracking-tight wrap-anywhere"
            }
          >
            {titleHref ? (
              <Link href={titleHref} className="transition-colors hover:text-accent-text">
                {entry.title}
              </Link>
            ) : (
              entry.title
            )}
          </Title>
          {editor && (
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" className="btn-quiet h-7 px-2.5" onClick={onEdit}>
                <Pencil /> Edit
              </button>
              <button
                type="button"
                className="btn-quiet size-7 p-0"
                aria-label="Delete"
                disabled={deleting}
                onClick={onDelete}
              >
                <Trash />
              </button>
            </div>
          )}
        </div>
        {entry.linkedPosts.length > 0 && (
          <p className="mt-3 flex flex-wrap gap-1.5">
            {entry.linkedPosts.map((post) => (
              <PostLink key={post.id} id={post.id} title={post.title} />
            ))}
          </p>
        )}
        {entry.body && (
          <div className="changelog-body mt-3">
            <RichText html={entry.body} />
          </div>
        )}
        {entry.contributors.length > 0 && (
          <div className="mt-6">
            <p className="text-[12px] font-medium text-muted">
              People who contributed to this update
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {entry.contributors.map((person) => (
                <li
                  key={person.id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-hover/70 py-1 pr-2.5 pl-1"
                >
                  <Avatar name={person.name} src={person.avatarUrl} size="xs" />
                  <span className="text-[12px]">{person.name}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {children}
        <ErrorText error={deleteError} />
      </div>
    </article>
  );
}

function BannerField({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function pick(file: File) {
    setBusy(true);
    setError(null);
    try {
      onChange(await uploadImage(file));
    } catch (err) {
      setError(err instanceof Error ? err : new Error(UPLOAD_FAILED));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="text-[12px] font-medium text-muted">Link preview image</p>
        <p className="mt-0.5 text-[12px] text-faint">
          Thumbnail for Discord, Slack, and other link embeds. Not shown on the page. 1200×630 works
          best. Leave empty to use the automatic card.
        </p>
      </div>
      <div className="flex items-center gap-3">
        <span className="inline-flex aspect-[1200/630] w-40 shrink-0 overflow-hidden rounded-xl bg-hover">
          {value ? <img src={value} alt="" className="size-full object-cover" /> : null}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void pick(file);
              e.target.value = "";
            }}
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              {busy ? "Uploading…" : value ? "Change" : "Add"}
            </button>
            {value && (
              <button
                type="button"
                className="btn-quiet h-7 px-2.5"
                disabled={busy}
                onClick={() => onChange("")}
              >
                Remove
              </button>
            )}
          </div>
          <ErrorText error={error} />
        </div>
      </div>
    </div>
  );
}

function FeedbackLink({
  linked,
  picking,
  onPick,
  onRemove,
  onToggle,
  onClose,
}: {
  linked: { id: number; title: string }[];
  picking: boolean;
  onPick: (id: number, title: string) => void;
  onRemove: (id: number) => void;
  onToggle: () => void;
  onClose: () => void;
}) {
  const full = linked.length >= CHANGELOG_LIMITS.suggestions;
  return (
    <div className="flex flex-col gap-2">
      {linked.length > 0 && (
        <ul className="flex flex-col gap-1">
          {linked.map((post) => (
            <li key={post.id} className="flex min-w-0 items-center gap-2">
              <PostLink id={post.id} title={post.title} />
              <button
                type="button"
                className="btn-quiet h-7 px-2"
                onClick={() => onRemove(post.id)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="btn-quiet h-7 w-fit px-2.5"
        disabled={full}
        onClick={onToggle}
      >
        <Hash /> {linked.length > 0 ? "Link another suggestion" : "Link feedback"}
      </button>
      {full && (
        <p className="text-[11px] text-faint">
          Up to {CHANGELOG_LIMITS.suggestions} suggestions per update.
        </p>
      )}
      {picking && !full && (
        <SuggestionPicker
          query=""
          excludeIds={linked.map((post) => post.id)}
          onPick={onPick}
          onClose={onClose}
        />
      )}
    </div>
  );
}

function ContributorFields({
  people,
  onChange,
}: {
  people: ChangelogEntry["contributors"];
  onChange: (people: ChangelogEntry["contributors"]) => void;
}) {
  const { data } = useChangelogPeople();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const chosen = new Set(people.map((person) => person.id));
  const needle = query.trim().toLowerCase();
  const matches = (data?.people ?? [])
    .filter((person) => !chosen.has(person.id))
    .filter((person) => !needle || person.name.toLowerCase().includes(needle))
    .slice(0, 8);

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[12px] font-medium text-muted">People who contributed to this update</p>
      {people.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {people.map((person) => (
            <li
              key={person.id}
              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-hover py-1 pr-1.5 pl-1"
            >
              <Avatar name={person.name} src={person.avatarUrl} size="xs" />
              <span className="text-[12px]">{person.name}</span>
              <button
                type="button"
                aria-label={`Remove ${person.name}`}
                className="text-faint hover:text-fg"
                onClick={() => onChange(people.filter((item) => item.id !== person.id))}
              >
                <Close width={10} height={10} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {people.length < CHANGELOG_LIMITS.contributors && (
        <div className="relative max-w-64">
          <input
            className="input"
            placeholder="Add someone"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          />
          {open && matches.length > 0 && (
            <ul className="menu absolute z-10 mt-1 w-full py-1">
              {matches.map((person) => (
                <li key={person.id}>
                  <button
                    type="button"
                    className="menu-item"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange([...people, person]);
                      setQuery("");
                      setOpen(false);
                    }}
                  >
                    <Avatar name={person.name} src={person.avatarUrl} size="xs" />
                    <span className="truncate">{person.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

const CHANGELOG_MARKDOWN = { headings: true, sections: true };

function ModeSwitch({
  mode,
  onChange,
}: {
  mode: "rich" | "markdown";
  onChange: (mode: "rich" | "markdown") => void;
}) {
  return (
    <div className="flex gap-1">
      {(["rich", "markdown"] as const).map((item) => (
        <button
          key={item}
          type="button"
          aria-pressed={mode === item}
          onClick={() => onChange(item)}
          className={`inline-flex h-7 items-center rounded-full px-3 text-[12px] font-medium transition-colors ${
            mode === item ? "bg-hover text-fg" : "text-muted hover:text-fg"
          }`}
        >
          {item === "rich" ? "Rich text" : "Markdown"}
        </button>
      ))}
    </div>
  );
}

function MarkdownField({
  value,
  onChange,
  html,
}: {
  value: string;
  onChange: (value: string) => void;
  html: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <textarea
        className="input min-h-40 resize-y rounded-2xl py-3 font-mono text-[12.5px] leading-5"
        value={value}
        maxLength={LIMITS.body}
        spellCheck={false}
        placeholder={
          "## New\n- Dark mode for the board\n\n## Fixed\n- **Votes** no longer reset on refresh"
        }
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="px-1 text-[11px] leading-4 text-faint">
        Use <code>## New</code>, <code>## Changed</code>, <code>## Fixed</code>, or{" "}
        <code>## Removed</code> to tag the bullets beneath, or start a line with{" "}
        <code>[Fixed]</code>. <code>**bold**</code>, <code>*italic*</code>,{" "}
        <code>~~strikethrough~~</code>, <code>`code`</code>, <code>```</code> code blocks,{" "}
        <code>-# subtext</code>, <code>&gt; quotes</code>, <code>[links](https://…)</code>, and
        lists work too.
      </p>
      {html && (
        <div className="flex flex-col gap-2 rounded-2xl bg-bg p-4">
          <span className="text-[11px] font-medium text-muted">Live preview</span>
          <div className="changelog-body">
            <RichText html={html} />
          </div>
        </div>
      )}
    </div>
  );
}

function localPublicationTime(timestamp: number) {
  const date = new Date(timestamp * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function EntryForm({
  entry,
  pending,
  error,
  onDone,
  onSubmit,
}: {
  entry?: ChangelogEntry;
  pending?: boolean;
  error?: Error | null;
  onDone: () => void;
  onSubmit?: (body: ChangelogDraft) => void;
}) {
  const create = useCreateChangelogEntry();
  const draft = useAiChangelog();
  const { data: me } = useMe();
  const [, navigate] = useLocation();
  const [editorKey, setEditorKey] = useState(0);
  const [title, setTitle] = useState(entry?.title ?? "");
  const [body, setBody] = useState(entry?.body ?? "");
  const [markdown, setMarkdown] = useState(entry?.markdown ?? "");
  const [mode, setMode] = useState<"rich" | "markdown">(entry?.markdown ? "markdown" : "rich");
  const [contributors, setContributors] = useState(entry?.contributors ?? []);
  const [linked, setLinked] = useState(entry?.linkedPosts ?? []);
  const [imageUrl, setImageUrl] = useState(entry?.imageUrl ?? "");
  const [picking, setPicking] = useState(false);
  const [publicationStatus, setPublicationStatus] = useState<ChangelogPublicationStatus>(
    entry?.publicationStatus ?? "draft",
  );
  const [schedule, setSchedule] = useState(
    entry?.publicationStatus === "scheduled" && entry.publishedAt !== null
      ? localPublicationTime(entry.publishedAt)
      : "",
  );
  const [preview, setPreview] = useState(false);
  const [missingTitle, setMissingTitle] = useState(false);
  const titleInput = useRef<HTMLInputElement>(null);
  const rendered = mode === "markdown" ? markdownToHtml(markdown, CHANGELOG_MARKDOWN) : body;
  const busy = pending ?? create.isPending;

  function switchMode(next: "rich" | "markdown") {
    if (next === mode) return;
    if (next === "rich" && markdown.trim()) {
      setBody(markdownToHtml(markdown, CHANGELOG_MARKDOWN));
      setMarkdown("");
      setEditorKey((key) => key + 1);
    }
    setMode(next);
  }
  const failure = error === undefined ? create.error : error;

  function writeDraft(postIds: number[]) {
    draft.mutate(postIds, {
      onSuccess: (result) => {
        setTitle(result.title);
        setBody(result.body);
        setMarkdown("");
        setMode("rich");
        setEditorKey((key) => key + 1);
      },
    });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setMissingTitle(true);
      titleInput.current?.focus();
      return;
    }
    const next: ChangelogDraft = {
      publicationStatus,
      ...(publicationStatus === "scheduled"
        ? { publishAt: Math.floor(new Date(schedule).getTime() / 1000) }
        : {}),
      title: title.trim(),
      ...(mode === "markdown" ? { markdown } : { body }),
      postIds: linked.map((post) => post.id),
      imageUrl,
      contributorIds: contributors.map((person) => person.id),
    };
    if (onSubmit) {
      onSubmit(next);
      return;
    }
    create.mutate(next, {
      onSuccess: (created) => {
        setTitle("");
        setBody("");
        setMarkdown("");
        navigate(`/changelog/${created.id}`);
      },
    });
  }

  return (
    <form onSubmit={submit} className="card overflow-hidden">
      <input
        ref={titleInput}
        className="h-12 w-full bg-transparent px-4 text-[13px] outline-none placeholder:text-faint"
        placeholder="Update title"
        value={title}
        maxLength={LIMITS.title}
        onChange={(e) => {
          setTitle(e.target.value);
          setMissingTitle(false);
        }}
        aria-invalid={missingTitle}
      />
      <div className="flex flex-col gap-3 px-4 pb-3">
        {preview ? (
          <div className="flex flex-col gap-3 rounded-2xl bg-bg p-4">
            <span className="text-[11px] font-medium text-muted">Preview · not published</span>
            <h2 className="text-lg font-semibold tracking-tight wrap-anywhere">
              {title || "Untitled update"}
            </h2>
            {linked.length > 0 && (
              <p className="flex flex-wrap gap-1.5">
                {linked.map((post) => (
                  <PostLink key={post.id} id={post.id} title={post.title} />
                ))}
              </p>
            )}
            <div className="changelog-body">
              <RichText html={rendered} />
            </div>
            {contributors.length > 0 && (
              <p className="text-[12px] text-muted">
                Contributors: {contributors.map((person) => person.name).join(", ")}
              </p>
            )}
          </div>
        ) : (
          <>
            <ModeSwitch mode={mode} onChange={switchMode} />
            {mode === "markdown" ? (
              <MarkdownField value={markdown} onChange={setMarkdown} html={rendered} />
            ) : (
              <Editor
                key={editorKey}
                value={body}
                onChange={setBody}
                placeholder="What changed?  Type / for New, Fixed, Removed…  # to link a suggestion"
                maxLength={LIMITS.body}
                mentions
                headings
                sections
              />
            )}
          </>
        )}
        <ContributorFields people={contributors} onChange={setContributors} />
        <BannerField value={imageUrl} onChange={setImageUrl} />
        <FeedbackLink
          linked={linked}
          picking={picking}
          onPick={(id, picked) => {
            setLinked((current) =>
              current.some((post) => post.id === id)
                ? current
                : [...current, { id, title: picked }],
            );
            setPicking(false);
          }}
          onRemove={(id) => setLinked((current) => current.filter((post) => post.id !== id))}
          onToggle={() => setPicking((open) => !open)}
          onClose={() => setPicking(false)}
        />
        {me?.aiEnabled && can(me, "view_team_notes") && linked.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              className="btn-ghost h-8 w-fit"
              disabled={draft.isPending}
              onClick={() => writeDraft(linked.map((post) => post.id))}
            >
              {draft.isPending ? "Drafting…" : "Draft from linked feedback with AI"}
            </button>
            <ErrorText error={draft.error} />
          </div>
        )}
        <div className="flex flex-col gap-2 border-t pt-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] text-muted">Publication</span>
            <Select
              label="Publication"
              value={publicationStatus}
              disabled={busy}
              onChange={setPublicationStatus}
              options={[
                { value: "draft", label: "Save as draft" },
                {
                  value: "published",
                  label:
                    entry?.publicationStatus === "published" ? "Keep published" : "Publish now",
                },
                { value: "scheduled", label: "Schedule for later" },
              ]}
            />
          </div>
          {publicationStatus === "scheduled" ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] text-muted">Publish date and time</span>
              <input
                type="datetime-local"
                className="input"
                value={schedule}
                min={localPublicationTime(Math.floor(Date.now() / 1000) + 60)}
                required
                disabled={busy}
                onChange={(event) => setSchedule(event.target.value)}
              />
              <span className="text-[11px] text-muted">
                Your time zone: {Intl.DateTimeFormat().resolvedOptions().timeZone}. Visible only to
                staff until this time.
              </span>
            </label>
          ) : (
            <p className="text-[11px] text-muted">
              {publicationStatus === "draft"
                ? "Drafts are visible only to staff. You can return to edit and publish later."
                : "This update will appear in the public changelog when it is enabled."}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t pt-3">
          <ErrorText error={failure} />
          {missingTitle && (
            <p className="text-xs text-rose-500">Add a title to save this update.</p>
          )}
          <button
            type="button"
            className="btn-quiet"
            aria-pressed={preview}
            onClick={() => setPreview((value) => !value)}
          >
            {preview ? "Back to editor" : "Preview"}
          </button>
          <div className="flex-1" />
          <button type="button" className="btn-quiet" onClick={onDone}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy
              ? "Saving…"
              : publicationStatus === "draft"
                ? "Save draft"
                : publicationStatus === "scheduled"
                  ? "Schedule update"
                  : entry?.publicationStatus === "published"
                    ? "Save changes"
                    : "Publish now"}
          </button>
        </div>
      </div>
    </form>
  );
}

function ReactionButton({
  item,
  row,
  disabled,
  onPress,
}: {
  item: (typeof CHANGELOG_REACTIONS)[number];
  row: ChangelogEntry["reactions"][number] | undefined;
  disabled: boolean;
  onPress: () => void;
}) {
  const hover = useHoverCard();
  const mine = Boolean(row?.mine);
  const count = row?.count ?? 0;
  const people = row?.people ?? [];
  const hidden = Math.max(count - people.length, 0);

  return (
    <>
      <button
        type="button"
        aria-pressed={mine}
        aria-label={item.label}
        disabled={disabled}
        {...(count > 0 ? hover.bind : {})}
        onClick={onPress}
        className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] transition-colors ${
          mine
            ? "bg-accent-soft font-medium text-fg"
            : "bg-hover/70 text-muted hover:bg-hover hover:text-fg"
        }`}
      >
        <span aria-hidden>{item.emoji}</span>
        <span>{item.label}</span>
        {count > 0 && <span className="tabular-nums text-faint">{count}</span>}
      </button>
      {count > 0 && hover.anchor && (
        <PeopleCard
          anchor={hover.anchor}
          title={`${item.emoji} ${item.label}`}
          people={people}
          footer={hidden > 0 ? `+${hidden} more` : undefined}
        />
      )}
    </>
  );
}

function Reactions({ id, reactions }: { id: number; reactions: ChangelogEntry["reactions"] }) {
  const { data: me } = useMe();
  const react = useChangelogReaction(id);
  const [needSignIn, setNeedSignIn] = useState(false);
  const user = me?.user;
  const suspended = Boolean(user?.suspended);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {CHANGELOG_REACTIONS.map((item) => (
          <ReactionButton
            key={item.id}
            item={item}
            row={reactions.find((reaction) => reaction.id === item.id)}
            disabled={react.isPending || suspended}
            onPress={() => {
              if (!user) {
                setNeedSignIn(true);
                return;
              }
              react.mutate(item.id as ChangelogReaction);
            }}
          />
        ))}
      </div>
      {needSignIn && (
        <p className="text-[12px] text-muted">
          <Link href="/signin" className="font-medium text-fg">
            Sign in
          </Link>{" "}
          to react.
        </p>
      )}
      {suspended && <p className="text-xs text-rose-500">Your account has been suspended.</p>}
      <ErrorText error={react.error} />
    </div>
  );
}

function Comments({ id, comments }: { id: number; comments: ChangelogComment[] }) {
  return (
    <section id="comments" className="mt-8 flex scroll-mt-24 flex-col gap-5 border-t pt-6">
      <h2 className="text-[13px] font-medium">
        Comments
        <span className="ml-2 text-faint tabular-nums">{comments.length}</span>
      </h2>
      {comments.length > 0 && (
        <ul className="flex flex-col gap-5">
          {comments.map((comment) => (
            <CommentItem key={comment.id} entryId={id} comment={comment} />
          ))}
        </ul>
      )}
      <CommentForm entryId={id} />
    </section>
  );
}

function CommentItem({ entryId, comment }: { entryId: number; comment: ChangelogComment }) {
  const remove = useDeleteChangelogComment(entryId);
  return (
    <li id={`comment-${comment.id}`} className="flex scroll-mt-24 gap-3 rounded-xl">
      <Avatar
        name={comment.authorName}
        src={comment.authorAvatar}
        team={comment.isTeam}
        size="md"
      />
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[13px] font-medium">{comment.authorName}</span>
          {comment.bot && <BotBadge />}
          <RoleStack roles={comment.authorRoles} />
          <span className="text-[12px] text-faint">{timeAgo(comment.createdAt)}</span>
          {comment.canDelete && (
            <button
              type="button"
              className="rounded-full px-2 py-0.5 text-[12px] font-medium text-muted transition-colors hover:bg-hover hover:text-fg"
              disabled={remove.isPending}
              onClick={() => {
                if (confirm("Delete this comment?")) remove.mutate(comment.id);
              }}
            >
              Delete
            </button>
          )}
        </p>
        <div className="mt-1">
          <RichText html={comment.body} />
        </div>
        <ErrorText error={remove.error} />
      </div>
    </li>
  );
}

function CommentForm({ entryId }: { entryId: number }) {
  const { data: me } = useMe();
  const { data: methods } = useAuthMethods();
  const add = useAddChangelogComment(entryId);
  const [body, setBody] = useState("");
  const user = me?.user;
  const suspended = Boolean(user?.suspended);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!user || isEmptyHtml(body)) return;
    add.mutate(body, { onSuccess: () => setBody("") });
  }

  return (
    <form onSubmit={submit} className="card px-3 pt-2.5 pb-2">
      <Editor
        value={body}
        onChange={setBody}
        placeholder="Write a comment…  Type @ to mention someone"
        maxLength={LIMITS.comment}
        people
      />
      {!user && Boolean(methods?.providers.length) && (
        <div className="mt-3">
          <OAuthButtons next="board" className="btn-quiet h-9 w-full bg-hover" />
        </div>
      )}
      {add.error && (
        <div className="mt-3">
          <ErrorText error={add.error} />
        </div>
      )}
      <div className="mt-4 flex items-center gap-3">
        {user ? (
          <span className="inline-flex min-w-0 items-center gap-1.5 px-1 text-[13px] text-muted">
            <Avatar name={user.name} src={user.avatarUrl} size="xs" />
            <span className="truncate">{user.name}</span>
          </span>
        ) : (
          <p className="min-w-0 text-[12px] text-muted">
            <Link href="/signin" className="font-medium text-fg">
              Sign in
            </Link>{" "}
            to comment.
          </p>
        )}
        <div className="flex-1" />
        {suspended && <p className="text-xs text-rose-500">Your account has been suspended.</p>}
        <button
          type="submit"
          className="btn-primary h-7 px-2.5"
          disabled={add.isPending || !user || suspended || isEmptyHtml(body)}
        >
          Comment
        </button>
      </div>
    </form>
  );
}
