import { TASK_STATUS_LABELS, type TaskStatus } from "@usercue/shared";
import { type DragEvent, useState } from "react";
import type { Task } from "../lib/api";
import { type TaskOptions, useUpdateTask } from "../lib/workQueries";
import { Plus } from "./icons";
import { QuickAdd } from "./QuickAdd";
import { useToast } from "./ui";
import { TASK_DRAG_TYPE, TaskCard, TaskStatusIcon } from "./work";

const COLUMNS: TaskStatus[] = ["todo", "in_progress", "blocked", "done", "cancelled"];
const DONE_LIMIT = 12;

export function TaskBoard({
  tasks,
  showDone,
  showCancelled,
  onCreate,
  creating,
  error,
}: {
  tasks: Task[];
  showDone: boolean;
  showCancelled: boolean;
  onCreate: (title: string, options: TaskOptions, done: () => void) => void;
  creating: boolean;
  error: Error | null;
}) {
  const columns = COLUMNS.filter(
    (status) => (status !== "done" || showDone) && (status !== "cancelled" || showCancelled),
  );
  return (
    <div className="flex h-full items-start gap-3 overflow-x-auto px-6 pb-6 sm:px-8">
      {columns.map((status) => {
        const items = tasks.filter((task) => task.status === status);
        const shown =
          status === "done"
            ? [...items]
                .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
                .slice(0, DONE_LIMIT)
            : items;
        return (
          <Column
            key={status}
            status={status}
            items={shown}
            total={items.length}
            onCreate={onCreate}
            creating={creating}
            error={error}
          />
        );
      })}
    </div>
  );
}

function Column({
  status,
  items,
  total,
  onCreate,
  creating,
  error,
}: {
  status: TaskStatus;
  items: Task[];
  total: number;
  onCreate: (title: string, options: TaskOptions, done: () => void) => void;
  creating: boolean;
  error: Error | null;
}) {
  const update = useUpdateTask();
  const toast = useToast();
  const [over, setOver] = useState(false);
  const [adding, setAdding] = useState(false);

  const isTaskDrag = (event: DragEvent) => event.dataTransfer.types.includes(TASK_DRAG_TYPE);

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    const id = Number(event.dataTransfer.getData(TASK_DRAG_TYPE));
    if (!id) return;
    update.mutate({ id, status }, { onError: (e) => toast({ message: e.message, tone: "error" }) });
  }

  return (
    <section
      aria-label={TASK_STATUS_LABELS[status]}
      onDragOver={(event) => {
        if (!isTaskDrag(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(false);
      }}
      onDrop={onDrop}
      className={`flex max-h-full w-72 shrink-0 flex-col rounded-2xl p-1.5 transition-colors ${
        over ? "bg-hover" : "bg-surface"
      }`}
    >
      <header className="flex h-9 shrink-0 items-center gap-2 px-2.5">
        <TaskStatusIcon status={status} size={13} />
        <h2 className="text-[12px] font-medium">{TASK_STATUS_LABELS[status]}</h2>
        <span className="text-[12px] text-faint tabular-nums">{total}</span>
        <button
          type="button"
          aria-label={`Add a task to ${TASK_STATUS_LABELS[status]}`}
          title="Add task"
          onClick={() => setAdding(true)}
          className="ml-auto inline-flex size-6 items-center justify-center rounded-md text-faint transition-colors hover:bg-fg/[0.08] hover:text-fg"
        >
          <Plus width={13} height={13} />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-0.5 pb-0.5">
        {adding && (
          <QuickAdd
            autoFocus
            compact
            placeholder="Task title"
            pending={creating}
            error={error}
            onCancel={() => setAdding(false)}
            defaults={{ status }}
            onSubmit={onCreate}
          />
        )}
        {items.map((task) => (
          <TaskCard key={task.id} task={task} />
        ))}
        {items.length === 0 && !adding && (
          <p className="px-2.5 py-6 text-center text-[12px] text-faint">
            {over ? "Drop to move here" : "Nothing here"}
          </p>
        )}
        {total > items.length && (
          <p className="px-2.5 py-2 text-center text-[11px] text-faint">
            {total - items.length} older hidden
          </p>
        )}
      </div>
    </section>
  );
}
