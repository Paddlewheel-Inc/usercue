import type { Sort } from "@usercue/shared";
import { type FormEvent, type ReactNode, useState } from "react";
import { type Filter, filterQuery } from "../lib/adminFilter";
import { useMe, usePostAuthors, useSavedViews, useSaveView } from "../lib/queries";
import { useWorkflow } from "../lib/workflow";
import { useTaskStaff } from "../lib/workQueries";
import { DatePicker } from "./DatePicker";
import { Search, Sliders } from "./icons";
import { TagFilter } from "./PostFilterExtras";
import { Select } from "./Select";
import { ErrorText } from "./ui";

const SORT_OPTIONS: { value: Sort; label: string }[] = [
  { value: "new", label: "Newest" },
  { value: "top", label: "Most votes" },
  { value: "discussed", label: "Most discussed" },
  { value: "priority", label: "Priority score" },
];

const MIN_VOTE_OPTIONS = ["", "3", "5", "10", "25", "50"].map((value) => ({
  value,
  label: value ? `${value}+ votes` : "Any votes",
}));

const VISIBILITY_OPTIONS: { value: "" | "public" | "private"; label: string }[] = [
  { value: "", label: "Any" },
  { value: "public", label: "Public" },
  { value: "private", label: "Private" },
];

type Patch = (patch: Partial<Filter>) => void;

const PANEL_KEYS = [
  "assignee",
  "author",
  "minVotes",
  "createdAfter",
  "createdBefore",
  "privateStatus",
  "visibility",
] as const;

const CLEARED: Partial<Filter> = {
  assignee: undefined,
  author: undefined,
  minVotes: undefined,
  createdAfter: undefined,
  createdBefore: undefined,
  tag: undefined,
  tagMode: undefined,
  privateStatus: undefined,
  visibility: undefined,
};

export function RequestSort({ filter, onChange }: { filter: Filter; onChange: Patch }) {
  const { data: me } = useMe();
  const sorts = me?.triageBoards.length
    ? SORT_OPTIONS
    : SORT_OPTIONS.filter((o) => o.value !== "priority");
  return (
    <div className="w-36">
      <Select
        label="Sort by"
        value={filter.sort ?? "new"}
        options={sorts}
        onChange={(sort) => onChange({ sort })}
      />
    </div>
  );
}

export function RequestFilters({ filter, onChange }: { filter: Filter; onChange: Patch }) {
  const { data: staff = [] } = useTaskStaff();
  const { data: authors = [] } = usePostAuthors(filter.board);
  const { privateStatuses } = useWorkflow();
  const panelCount = PANEL_KEYS.filter((key) => Boolean(filter[key])).length;
  const hasAny = panelCount > 0 || Boolean(filter.tag);
  const [open, setOpen] = useState(panelCount > 0);

  const assigneeOptions = [
    { value: "", label: "Anyone" },
    { value: "none", label: "Unassigned" },
    ...staff.map((person) => ({
      value: String(person.id),
      label: person.name,
    })),
  ];
  const authorOptions = [
    { value: "", label: "Any author" },
    { value: "none", label: "Guest posts" },
    ...authors
      .filter((author) => author.id !== null)
      .map((author) => ({ value: String(author.id), label: author.name })),
  ];

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input
            className="input pl-8"
            type="search"
            aria-label="Search requests"
            placeholder="Search requests…"
            value={filter.q ?? ""}
            onChange={(e) => onChange({ q: e.target.value || undefined })}
          />
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="request-filter-panel"
          aria-label={panelCount ? `Filters, ${panelCount} active` : "Filters"}
          onClick={() => setOpen((value) => !value)}
          className={`relative inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-colors ${
            open || panelCount
              ? "bg-accent-soft text-accent-text"
              : "bg-hover text-muted hover:text-fg"
          }`}
        >
          <Sliders width={15} height={15} />
          {panelCount > 0 && (
            <span className="absolute -top-1 -right-1 grid size-4 place-items-center rounded-full bg-accent text-[10px] leading-none font-semibold text-white tabular-nums">
              {panelCount}
            </span>
          )}
        </button>
      </div>

      <TagFilter filter={filter} onChange={onChange} board={filter.board} scroll />

      {open && (
        <div
          id="request-filter-panel"
          className="flex animate-rise flex-col gap-3 rounded-2xl bg-surface p-3 shadow-[var(--shadow)]"
        >
          <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
            <Field label="Assignee">
              <Select
                label="Assignee"
                value={filter.assignee ?? ""}
                options={assigneeOptions}
                onChange={(assignee) => onChange({ assignee: assignee || undefined })}
              />
            </Field>
            <Field label="Author">
              <Select
                label="Author"
                value={filter.author ?? ""}
                options={authorOptions}
                onChange={(author) => onChange({ author: author || undefined })}
              />
            </Field>
            <Field label="Visibility">
              <Select
                label="Visibility"
                value={filter.visibility ?? ""}
                options={VISIBILITY_OPTIONS}
                onChange={(visibility) => onChange({ visibility: visibility || undefined })}
              />
            </Field>
            <Field label="Private status">
              <Select
                label="Private status"
                value={filter.privateStatus ?? ""}
                options={[
                  { value: "", label: "Any" },
                  ...privateStatuses.map((status) => ({ value: status.id, label: status.name })),
                ]}
                onChange={(privateStatus) =>
                  onChange({ privateStatus: privateStatus || undefined })
                }
              />
            </Field>
            <Field label="Minimum votes" className="col-span-2">
              <Select
                label="Minimum votes"
                value={filter.minVotes ?? ""}
                options={MIN_VOTE_OPTIONS}
                onChange={(minVotes) => onChange({ minVotes: minVotes || undefined })}
              />
            </Field>
            <Field label="From">
              <DatePicker
                label="Created from"
                placeholder="Any date"
                value={filter.createdAfter ?? ""}
                onChange={(createdAfter) => onChange({ createdAfter: createdAfter || undefined })}
              />
            </Field>
            <Field label="To">
              <DatePicker
                label="Created until"
                placeholder="Any date"
                value={filter.createdBefore ?? ""}
                onChange={(createdBefore) =>
                  onChange({ createdBefore: createdBefore || undefined })
                }
              />
            </Field>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5">
            <button
              type="button"
              disabled={!hasAny}
              onClick={() => onChange(CLEARED)}
              className="rounded-full px-2 py-1 text-[12px] text-muted transition-colors hover:text-fg disabled:pointer-events-none disabled:opacity-40"
            >
              Clear filters
            </button>
            <SaveView filter={filter} />
          </div>
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <span className="pl-1 text-[11px] font-medium text-faint">{label}</span>
      {children}
    </div>
  );
}

function SaveView({ filter }: { filter: Filter }) {
  const { data: views = [] } = useSavedViews();
  const save = useSaveView();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const query = filterQuery(filter);
  if (!query || views.some((view) => view.query === query)) return null;

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      { name, query },
      {
        onSuccess: () => {
          setName("");
          setNaming(false);
        },
      },
    );
  }

  if (!naming) {
    return (
      <button
        type="button"
        className="rounded-full px-2 py-1 text-[12px] font-medium text-accent-text transition-colors hover:bg-hover"
        onClick={() => setNaming(true)}
      >
        Save as view
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-1 flex-col gap-1.5">
      <div className="flex gap-1.5">
        <input
          className="input h-8 min-w-0"
          placeholder="View name"
          value={name}
          maxLength={40}
          autoFocus
          required
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn-primary h-8 px-3" disabled={save.isPending}>
          Save
        </button>
        <button
          type="button"
          className="btn-quiet h-8 px-3"
          aria-label="Cancel"
          onClick={() => setNaming(false)}
        >
          Cancel
        </button>
      </div>
      <ErrorText error={save.error} />
    </form>
  );
}
