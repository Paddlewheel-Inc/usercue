import {
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  type TaskPriority,
  type TaskStatus,
  todayDateOnly,
} from "@usercue/shared";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Task } from "../lib/api";
import { useMe, useTags } from "../lib/queries";
import type { TaskGroup, TaskPrefs, TaskScope, TaskView } from "../lib/taskPrefs";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import {
  type TaskFilters,
  type TaskOptions,
  useCreateTask,
  useTaskCounts,
  useTaskPages,
} from "../lib/workQueries";
import { BoardView, ChevronDown, ListView, Plus, Search, TimelineView } from "./icons";
import { LoadMore } from "./LoadMore";
import { QuickAdd } from "./QuickAdd";
import { Select } from "./Select";
import { TaskBoard } from "./TaskBoard";
import { TaskTimeline } from "./TaskTimeline";
import { Avatar } from "./ui";
import { PriorityMark, Segmented, TaskRow, TaskStatusIcon } from "./work";

const SCOPES: { value: TaskScope; label: string }[] = [
  { value: "mine", label: "Mine" },
  { value: "everyone", label: "Everyone" },
  { value: "unowned", label: "Unowned" },
];

const VIEWS: { value: TaskView; label: string; icon: ReactNode }[] = [
  { value: "list", label: "List", icon: <ListView /> },
  { value: "board", label: "Board", icon: <BoardView /> },
  { value: "timeline", label: "Timeline", icon: <TimelineView /> },
];

const GROUPS: { value: TaskGroup; label: string }[] = [
  { value: "status", label: "Group by status" },
  { value: "priority", label: "Group by priority" },
  { value: "manager", label: "Group by manager" },
  { value: "due", label: "Group by due date" },
  { value: "none", label: "No grouping" },
];

const PRIORITY_FILTER: { value: TaskPriority | ""; label: string }[] = [
  { value: "", label: "Any priority" },
  ...[...TASK_PRIORITIES]
    .reverse()
    .filter((value) => value !== "none")
    .map((value) => ({ value, label: `${TASK_PRIORITY_LABELS[value]} priority` })),
];

const STATUS_ORDER: TaskStatus[] = ["in_progress", "blocked", "todo", "done", "cancelled"];
const PRIORITY_ORDER: TaskPriority[] = ["urgent", "high", "medium", "low", "none"];

const isFinished = (task: Task) => task.status === "done" || task.status === "cancelled";

interface Group {
  key: string;
  label: string;
  icon?: ReactNode;
  items: Task[];
  defaults?: TaskOptions;
}

function groupTasks(tasks: Task[], by: TaskGroup): Group[] {
  if (by === "none") return tasks.length ? [{ key: "all", label: "All tasks", items: tasks }] : [];

  if (by === "status") {
    return STATUS_ORDER.map((status) => ({
      key: status,
      label: TASK_STATUS_LABELS[status],
      icon: <TaskStatusIcon status={status} size={13} />,
      items: tasks.filter((task) => task.status === status),
      defaults: { status },
    })).filter((group) => group.items.length > 0);
  }

  if (by === "priority") {
    return PRIORITY_ORDER.map((priority) => ({
      key: priority,
      label: priority === "none" ? "No priority" : TASK_PRIORITY_LABELS[priority],
      icon: <PriorityMark priority={priority} showEmpty />,
      items: tasks.filter((task) => task.priority === priority),
      defaults: { priority },
    })).filter((group) => group.items.length > 0);
  }

  if (by === "manager") {
    const people = new Map<number, Group>();
    const unmanaged: Task[] = [];
    for (const task of tasks) {
      if (!task.manager) {
        unmanaged.push(task);
        continue;
      }
      const group: Group = people.get(task.manager.id) ?? {
        key: `m${task.manager.id}`,
        label: task.manager.name,
        icon: <Avatar name={task.manager.name} src={task.manager.avatarUrl} size="sm" />,
        items: [],
        defaults: { managerId: task.manager.id },
      };
      group.items.push(task);
      people.set(task.manager.id, group);
    }
    const sorted = [...people.values()].sort((a, b) => a.label.localeCompare(b.label));
    if (unmanaged.length) sorted.push({ key: "none", label: "No manager", items: unmanaged });
    return sorted;
  }

  const today = todayDateOnly();
  const week = todayDateOnly(new Date(Date.now() + 7 * 86_400_000));
  const buckets: { key: string; label: string; items: Task[] }[] = [
    { key: "overdue", label: "Overdue", items: [] },
    { key: "today", label: "Today", items: [] },
    { key: "week", label: "Next 7 days", items: [] },
    { key: "later", label: "Later", items: [] },
    { key: "none", label: "No due date", items: [] },
    { key: "finished", label: "Finished", items: [] },
  ];
  for (const task of tasks) {
    const key = isFinished(task)
      ? "finished"
      : !task.dueDate
        ? "none"
        : task.dueDate < today
          ? "overdue"
          : task.dueDate === today
            ? "today"
            : task.dueDate <= week
              ? "week"
              : "later";
    buckets.find((bucket) => bucket.key === key)?.items.push(task);
  }
  return buckets.filter((bucket) => bucket.items.length > 0);
}

function Summary({ open, overdue, blocked }: { open: number; overdue: number; blocked: number }) {
  if (!open) return null;
  return (
    <p className="text-[12px] text-muted">
      {open} open
      {overdue > 0 && (
        <>
          {" · "}
          <span className="font-medium text-rose-500">{overdue} overdue</span>
        </>
      )}
      {blocked > 0 && ` · ${blocked} blocked`}
    </p>
  );
}

export function TaskBrowser({
  prefs,
  onChange,
  selected,
  compact = false,
}: {
  prefs: TaskPrefs;
  onChange: (patch: Partial<TaskPrefs>) => void;
  selected?: number;
  compact?: boolean;
}) {
  const { data: me } = useMe();
  const { data: tags = [] } = useTags();
  const tag = tags.find((item) => item.id === prefs.tag);
  const create = useCreateTask();
  const composer = useRef<HTMLInputElement>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [addingTo, setAddingTo] = useState<string | null>(null);

  const board = prefs.view === "board" && !compact;
  const timeline = prefs.view === "timeline" && !compact;
  const allStatuses = board || prefs.finished;
  const filters: TaskFilters = {
    person: prefs.scope === "mine" ? "me" : prefs.scope === "unowned" ? "none" : undefined,
    status: allStatuses ? undefined : "open",
    priority: prefs.priority || undefined,
    tag: tag && String(tag.id),
    q: useDebouncedValue(prefs.q.trim(), 250) || undefined,
    subtasks: prefs.subtasks ? "true" : "false",
  };
  const page = useTaskPages(filters);
  const { data: totals } = useTaskCounts(filters);
  const { data: tasks = [], isLoading } = page;

  const groups = useMemo(() => groupTasks(tasks, prefs.group), [tasks, prefs.group]);
  const filtering = Boolean(prefs.q.trim() || prefs.priority || tag);

  useEffect(() => {
    if (board) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "c" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      composer.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [board]);

  function add(title: string, options: TaskOptions, done: () => void) {
    create.mutate(
      {
        title,
        memberIds: prefs.scope === "mine" && me?.user ? [me.user.id] : [],
        ...options,
      },
      { onSuccess: done },
    );
  }

  function toggle(key: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  const gutter = compact ? "px-4" : "px-6 sm:px-8";
  const column = board || compact ? "" : "mx-auto w-full max-w-4xl";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className={`flex shrink-0 flex-col gap-3 pt-5 pb-3 ${gutter}`}>
        <div className={`flex flex-col gap-3 ${column}`}>
          <div className="flex items-end justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <h1
                className={`flex items-baseline gap-2 font-semibold tracking-tight ${
                  compact ? "text-[15px]" : "text-[22px] leading-7"
                }`}
              >
                Tasks
                {compact && totals && (
                  <span className="text-[13px] font-medium text-faint tabular-nums">
                    {totals.total}
                  </span>
                )}
              </h1>
              {!compact && totals && <Summary {...totals} />}
            </div>
            {!compact && (
              <div className="w-36">
                <Segmented
                  label="View"
                  value={prefs.view}
                  options={VIEWS}
                  onChange={(view) => onChange({ view })}
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className={compact ? "w-full" : "w-60"}>
              <Segmented
                label="Scope"
                value={prefs.scope}
                options={SCOPES}
                onChange={(scope) => onChange({ scope })}
              />
            </div>
            <div className="relative min-w-40 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
              <input
                className="input pl-8"
                type="search"
                aria-label="Search tasks"
                placeholder="Search tasks…"
                value={prefs.q}
                maxLength={300}
                onChange={(e) => onChange({ q: e.target.value })}
              />
            </div>
            {!compact && (
              <>
                {!board && !timeline && (
                  <div className="w-44">
                    <Select
                      label="Group tasks"
                      value={prefs.group}
                      options={GROUPS}
                      onChange={(group: TaskGroup) => onChange({ group })}
                    />
                  </div>
                )}
                <div className="w-40">
                  <Select
                    label="Filter by priority"
                    value={prefs.priority}
                    options={PRIORITY_FILTER}
                    onChange={(priority: TaskPriority | "") => onChange({ priority })}
                  />
                </div>
                {tags.length > 0 && (
                  <div className="w-36">
                    <Select
                      label="Filter by tag"
                      value={String(tag?.id ?? 0)}
                      options={[
                        { value: "0", label: "Any tag" },
                        ...tags.map((item) => ({ value: String(item.id), label: item.name })),
                      ]}
                      onChange={(value) => onChange({ tag: Number(value) })}
                    />
                  </div>
                )}
              </>
            )}
            <Toggle
              pressed={prefs.finished}
              onClick={() => onChange({ finished: !prefs.finished })}
            >
              Finished
            </Toggle>
            {board && (
              <Toggle
                pressed={prefs.cancelled}
                onClick={() => onChange({ cancelled: !prefs.cancelled })}
              >
                Cancelled
              </Toggle>
            )}
            {!compact && (
              <Toggle
                pressed={prefs.subtasks}
                onClick={() => onChange({ subtasks: !prefs.subtasks })}
              >
                Sub-tasks
              </Toggle>
            )}
          </div>
        </div>
      </header>

      {board ? (
        <div className="min-h-0 flex-1 pt-1">
          <TaskBoard
            tasks={tasks}
            showDone={prefs.finished}
            showCancelled={prefs.cancelled}
            creating={create.isPending}
            error={create.error}
            onCreate={add}
          />
        </div>
      ) : (
        <div
          className={`min-h-0 flex-1 overflow-y-auto pb-10 ${compact ? "px-2" : "px-3 sm:px-5"}`}
        >
          <div className={`flex flex-col gap-4 ${column}`}>
            <div className="flex flex-col">
              <QuickAdd
                ref={composer}
                placeholder={
                  prefs.scope === "mine"
                    ? "Add a task for yourself (press C)"
                    : "Add a task (press C)"
                }
                pending={create.isPending}
                error={create.error}
                onSubmit={add}
              />
            </div>

            {timeline && tasks.length > 0 && <TaskTimeline tasks={tasks} />}
            {(timeline ? [] : groups).map((group) => {
              const closed = collapsed.has(group.key);
              return (
                <section key={group.key} className="flex flex-col">
                  {prefs.group !== "none" && (
                    <div className="group/head flex h-8 items-center gap-1 px-1">
                      <button
                        type="button"
                        aria-expanded={!closed}
                        onClick={() => toggle(group.key)}
                        className="inline-flex h-7 items-center gap-2 rounded-lg px-2 text-[12px] font-medium text-muted transition-colors hover:bg-hover/60 hover:text-fg"
                      >
                        <ChevronDown
                          width={11}
                          height={11}
                          className={`text-faint transition-transform ${closed ? "-rotate-90" : ""}`}
                        />
                        {group.icon}
                        {group.label}
                        <span className="text-faint tabular-nums">{group.items.length}</span>
                      </button>
                      {group.defaults && (
                        <button
                          type="button"
                          aria-label={`Add to ${group.label}`}
                          title="Add task"
                          onClick={() => {
                            if (closed) toggle(group.key);
                            setAddingTo(group.key);
                          }}
                          className="inline-flex size-6 items-center justify-center rounded-md text-faint pointer-fine:opacity-0 transition hover:bg-fg/[0.08] hover:text-fg focus-visible:opacity-100 group-hover/head:opacity-100"
                        >
                          <Plus width={13} height={13} />
                        </button>
                      )}
                    </div>
                  )}
                  {!closed && (
                    <div className="flex flex-col">
                      {addingTo === group.key && group.defaults && (
                        <QuickAdd
                          autoFocus
                          placeholder={`Add to ${group.label}`}
                          pending={create.isPending}
                          error={create.error}
                          onCancel={() => setAddingTo(null)}
                          defaults={group.defaults}
                          onSubmit={add}
                        />
                      )}
                      {group.items.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          active={task.id === selected}
                          compact={compact}
                        />
                      ))}
                    </div>
                  )}
                </section>
              );
            })}

            {!isLoading && !page.isError && groups.length === 0 && (
              <div className="flex flex-col items-center gap-1.5 px-6 py-14 text-center">
                <p className="text-[13px] font-medium">
                  {filtering
                    ? "No matching tasks"
                    : prefs.scope === "mine"
                      ? "Nothing on your plate"
                      : "No tasks here"}
                </p>
                <p className="max-w-[16rem] text-[12px] leading-5 text-muted">
                  {filtering
                    ? "Try a different search or clear the filters."
                    : prefs.scope === "mine"
                      ? "Add a task above, or switch to Everyone to see what the team is up to."
                      : "Add one above to get started."}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
      <LoadMore page={page} />
    </div>
  );
}

function Toggle({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-[12px] transition-colors ${
        pressed
          ? "bg-accent-soft font-medium text-accent-text"
          : "bg-hover text-muted hover:text-fg"
      }`}
    >
      {children}
    </button>
  );
}
