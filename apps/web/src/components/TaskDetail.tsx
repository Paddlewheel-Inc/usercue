import {
  type Health,
  TASK_STATUS_LABELS,
  type TaskPriority,
  type TaskStatus,
  WORK_LIMITS,
} from "@usercue/shared";
import { type ReactNode, useState } from "react";
import { Link } from "wouter";
import { isGone, type TaskActivity, type TaskDetail as TaskDetailData } from "../lib/api";
import { useFieldEdit } from "../lib/fieldEdit";
import { dateTimeLabel, timeAgo } from "../lib/format";
import {
  type TaskInput,
  useCreateTask,
  useDeleteTask,
  useDeleteTaskActivity,
  useLinkTaskPost,
  usePostTaskActivity,
  useTask,
  useTaskPages,
  useTaskStaff,
  useUnlinkTaskPost,
  useUpdateTask,
} from "../lib/workQueries";
import { AutoTextarea } from "./AutoTextarea";
import { BlockedSection } from "./BlockedSection";
import { DatePicker } from "./DatePicker";
import { PropertyRow, SectionTitle } from "./details";
import { ChevronDown, ChevronLeft, Trash } from "./icons";
import { LoadMore } from "./LoadMore";
import { QuickAdd } from "./QuickAdd";
import { RequestLinks } from "./RequestLinks";
import { Select } from "./Select";
import { TaskMembers } from "./TaskMembers";
import { TaskTags } from "./TaskTags";
import { Avatar, Empty, useToast } from "./ui";
import {
  CommentComposer,
  HEALTH_CHOICES,
  HealthBadge,
  MemberStack,
  TASK_PRIORITY_OPTIONS,
  TASK_STATUS_OPTIONS,
  TaskRow,
  TaskStatusIcon,
} from "./work";

export function TaskDetail({ id, onDeleted }: { id: number; onDeleted: () => void }) {
  const { data: task, isLoading, error } = useTask(id);
  if (isLoading) return <div className="min-h-40" aria-busy="true" />;
  if (!task || isGone(error))
    return <Empty title="Task not found">It may have been deleted.</Empty>;
  return <TaskBody key={task.id} task={task} onDeleted={onDeleted} />;
}

function TaskBody({ task, onDeleted }: { task: TaskDetailData; onDeleted: () => void }) {
  const toast = useToast();
  const update = useUpdateTask();
  const remove = useDeleteTask();
  const { data: staff = [] } = useTaskStaff();
  const title = useFieldEdit(task.title, true);
  const description = useFieldEdit(task.description);

  const patch = (changes: Partial<TaskInput>) =>
    update.mutate(
      { id: task.id, ...changes },
      { onError: (e) => toast({ message: e.message, tone: "error" }) },
    );

  const personOptions = (empty: string) => [
    {
      value: "0",
      label: empty,
      icon: <span className="size-5 shrink-0 rounded-full border border-dashed border-faint/60" />,
    },
    ...staff.map((person) => ({
      value: String(person.id),
      label: person.name,
      icon: <Avatar name={person.name} src={person.avatarUrl} size="sm" />,
    })),
  ];

  return (
    <article className="@container flex flex-col gap-8">
      <div className="flex items-center justify-between gap-3">
        <nav className="flex min-w-0 items-center gap-1 text-[12px] text-muted">
          <Link
            href="/admin/tasks"
            className="inline-flex shrink-0 items-center gap-1 rounded-full py-1 pr-2 pl-1 transition-colors hover:bg-hover hover:text-fg"
          >
            <ChevronLeft width={12} height={12} />
            Tasks
          </Link>
          {task.parentId && (
            <>
              <span className="text-faint">/</span>
              <Link
                href={`/admin/tasks/${task.parentId}`}
                className="max-w-56 truncate rounded-full px-2 py-1 transition-colors hover:bg-hover hover:text-fg"
              >
                {task.parentTitle}
              </Link>
            </>
          )}
          <span className="text-faint">/</span>
          <span className="px-1 text-faint tabular-nums">#{task.id}</span>
        </nav>
        {task.canDelete && (
          <button
            type="button"
            aria-label="Delete task"
            title="Delete task"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-rose-500/10 hover:text-rose-600"
            disabled={remove.isPending}
            onClick={() => {
              if (!confirm("Delete this task?")) return;
              remove.mutate(task.id, {
                onSuccess: onDeleted,
                onError: (cause) => toast({ message: cause.message, tone: "error" }),
              });
            }}
          >
            <Trash />
          </button>
        )}
      </div>

      <div className="grid gap-x-14 gap-y-10 @2xl:grid-cols-[minmax(0,1fr)_15rem] @2xl:grid-rows-[auto_1fr]">
        <div className="flex min-w-0 flex-col @2xl:col-start-1 @2xl:row-start-1">
          <div className="flex flex-col gap-1">
            <AutoTextarea
              aria-label="Task title"
              value={title.text}
              maxLength={WORK_LIMITS.taskTitle}
              className="-mx-2.5 w-[calc(100%+1.25rem)] rounded-xl bg-transparent px-2.5 py-1 text-[26px] leading-9 font-semibold tracking-tight outline-none transition-colors hover:bg-hover/50 focus:bg-hover/70"
              onChange={(e) => title.change(e.target.value.replace(/\n/g, " "))}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              onFocus={title.focus}
              onBlur={() => {
                const next = title.blur();
                if (next !== null) patch({ title: next });
              }}
            />
            <AutoTextarea
              aria-label="Description"
              placeholder="Add a description…"
              value={description.text}
              maxLength={WORK_LIMITS.taskDescription}
              className="-mx-2.5 min-h-12 w-[calc(100%+1.25rem)] rounded-xl bg-transparent px-2.5 py-2 text-[14px] leading-6 text-fg/90 outline-none transition-colors placeholder:text-faint hover:bg-hover/50 focus:bg-hover/70"
              onChange={(e) => description.change(e.target.value)}
              onFocus={description.focus}
              onBlur={() => {
                const next = description.blur();
                if (next !== null) patch({ description: next });
              }}
            />
          </div>
        </div>

        <aside className="flex flex-col gap-6 @2xl:col-start-2 @2xl:row-span-2 @2xl:row-start-1 @2xl:sticky @2xl:top-0 @2xl:self-start">
          <div className="flex flex-col">
            <PropertyRow label="Status">
              <Select
                quiet
                label="Status"
                value={task.status}
                options={TASK_STATUS_OPTIONS}
                onChange={(status: TaskStatus) => patch({ status })}
              />
            </PropertyRow>
            <PropertyRow label="Priority">
              <Select
                quiet
                label="Priority"
                value={task.priority}
                options={TASK_PRIORITY_OPTIONS}
                onChange={(priority: TaskPriority) => patch({ priority })}
              />
            </PropertyRow>
            <PropertyRow label="Manager">
              <Select
                quiet
                label="Manager"
                value={String(task.manager?.id ?? 0)}
                options={personOptions("No manager")}
                onChange={(value) => patch({ managerId: Number(value) || null })}
              />
            </PropertyRow>
            <PropertyRow label="Due date">
              <DatePicker
                quiet
                label="Due date"
                value={task.dueDate ?? ""}
                tone={task.overdue ? "text-rose-500" : ""}
                onChange={(dueDate) => patch({ dueDate })}
              />
            </PropertyRow>
            <PropertyRow label="Health">
              <Select
                quiet
                label="Health"
                value={(task.health ?? "") as Health | ""}
                options={HEALTH_CHOICES}
                onChange={(health: Health | "") => patch({ health })}
              />
            </PropertyRow>
            <PropertyRow label="Tags">
              <TaskTags
                value={task.tags.map((tag) => tag.id)}
                onChange={(tagIds) => patch({ tagIds })}
              />
            </PropertyRow>
            {task.subtasks.total === 0 && (
              <PropertyRow label="Parent">
                <ParentPicker task={task} onPick={(parentId) => patch({ parentId })} />
              </PropertyRow>
            )}
          </div>
          <TaskMembers task={task} staff={staff} />
          <p className="px-2 text-[11px] leading-5 text-faint">
            Created by {task.creatorName}
            <br />
            {dateTimeLabel(task.createdAt)}
          </p>
        </aside>

        <div className="flex min-w-0 flex-col gap-10 @2xl:col-start-1 @2xl:row-start-2">
          {!task.parentId && <Subtasks task={task} />}
          {task.status === "blocked" && (
            <BlockedSection
              task={task}
              onReason={(blockedReason) => patch({ blockedReason })}
              onUnblock={() => patch({ status: "in_progress" })}
            />
          )}
          <Blocking task={task} />
          <Requests task={task} />
          <Activity task={task} />
        </div>
      </div>
    </article>
  );
}

function ParentPicker({
  task,
  onPick,
}: {
  task: TaskDetailData;
  onPick: (parentId: number | null) => void;
}) {
  const page = useTaskPages({ status: "open", subtasks: "false" });
  const open = page.data ?? [];
  const candidates = open.filter(
    (item) => item.id !== task.id && !item.parentId && item.id !== task.parentId,
  );
  const options = [
    { value: "0", label: "No parent" },
    ...(task.parentId
      ? [{ value: String(task.parentId), label: task.parentTitle ?? "Parent" }]
      : []),
    ...candidates.map((item) => ({ value: String(item.id), label: item.title })),
  ];
  return (
    <div>
      <Select
        quiet
        label="Parent task"
        value={String(task.parentId ?? 0)}
        options={options}
        onChange={(value) => onPick(Number(value) || null)}
      />
      <LoadMore page={page} />
    </div>
  );
}

function Subtasks({ task }: { task: TaskDetailData }) {
  const create = useCreateTask();
  const { total, done } = task.subtasks;

  return (
    <section className="flex flex-col gap-2">
      <SectionTitle title="Sub-tasks" count={total > 0 ? `${done}/${total}` : undefined}>
        {total > 0 && (
          <span
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
            className="h-1 w-24 overflow-hidden rounded-full bg-hover"
          >
            <span
              className="block h-full rounded-full bg-accent transition-[width] duration-300"
              style={{ width: `${(done / total) * 100}%` }}
            />
          </span>
        )}
      </SectionTitle>
      <div className="-mx-1.5 flex flex-col">
        {task.subtaskList.map((item) => (
          <TaskRow key={item.id} task={item} compact />
        ))}
        <QuickAdd
          placeholder="Add a sub-task"
          pending={create.isPending}
          error={create.error}
          onSubmit={(text, finished) =>
            create.mutate(
              {
                title: text,
                parentId: task.id,
                managerId: task.manager?.id ?? null,
                memberIds: task.members.map((member) => member.id),
              },
              { onSuccess: finished },
            )
          }
        />
      </div>
    </section>
  );
}

function Blocking({ task }: { task: TaskDetailData }) {
  if (task.blocking.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle title="Blocking" count={task.blocking.length} />
      <ul className="-mx-1.5 flex flex-col">
        {task.blocking.map((item) => (
          <li key={item.id}>
            <Link
              href={`/admin/tasks/${item.id}`}
              className="flex h-10 items-center gap-3 rounded-xl px-3 transition-colors hover:bg-hover/60"
            >
              <TaskStatusIcon status={item.status} />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{item.title}</span>
              <MemberStack people={item.members} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Requests({ task }: { task: TaskDetailData }) {
  const link = useLinkTaskPost();
  const unlink = useUnlinkTaskPost();
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle title="Requests" count={task.posts.length} />
      <RequestLinks
        posts={task.posts}
        canEdit
        pending={link.isPending || unlink.isPending}
        error={link.error ?? unlink.error}
        onLink={(postId, done) => link.mutate({ id: task.id, postId }, { onSuccess: done })}
        onUnlink={(postId) => unlink.mutate({ id: task.id, postId })}
      />
    </section>
  );
}

function Activity({ task }: { task: TaskDetailData }) {
  const post = usePostTaskActivity();

  return (
    <section className="flex flex-col gap-4">
      <SectionTitle title="Activity" />
      <ol className="flex flex-col gap-4">
        <Event icon={<span className="size-1.5 rounded-full bg-faint" />}>
          <span className="font-medium text-fg">{task.creatorName}</span> created this task
          <Time at={task.createdAt} />
        </Event>
        {groupActivity(task.activity).map((segment, index) =>
          segment.kind === "run" ? (
            <ActivityRun key={`run-${index}`} taskId={task.id} items={segment.items} />
          ) : (
            <ActivityItem key={segment.item.id} taskId={task.id} item={segment.item} />
          ),
        )}
      </ol>
      <CommentComposer
        label="Add a comment"
        placeholder="Leave a comment…"
        status={task.status}
        health={(task.health ?? "") as Health | ""}
        pending={post.isPending}
        error={post.error}
        maxLength={WORK_LIMITS.taskActivity}
        onSubmit={(body, changes, done) =>
          post.mutate({ id: task.id, body, ...changes }, { onSuccess: done })
        }
      />
    </section>
  );
}

function Time({ at }: { at: number }) {
  return (
    <span className="ml-2 text-faint" title={dateTimeLabel(at)}>
      {timeAgo(at)}
    </span>
  );
}

function Event({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3 text-[12px] text-muted">
      <span className="grid size-6 shrink-0 place-items-center">{icon}</span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

type ActivitySegment =
  { kind: "item"; item: TaskActivity } | { kind: "run"; items: TaskActivity[] };

const COLLAPSE_FROM = 3;
const KEEP_LATEST = 2;

function groupActivity(items: TaskActivity[]): ActivitySegment[] {
  const segments: ActivitySegment[] = [];
  let run: TaskActivity[] = [];

  function flush(trailing: boolean) {
    const keep = trailing ? KEEP_LATEST : 0;
    const hidden = run.length - keep;
    if (hidden >= COLLAPSE_FROM) {
      segments.push({ kind: "run", items: run.slice(0, hidden) });
      for (const item of run.slice(hidden)) segments.push({ kind: "item", item });
    } else {
      for (const item of run) segments.push({ kind: "item", item });
    }
    run = [];
  }

  for (const item of items) {
    if (item.kind === "comment") {
      flush(false);
      segments.push({ kind: "item", item });
    } else {
      run.push(item);
    }
  }
  flush(true);
  return segments;
}

function ActivityRun({ taskId, items }: { taskId: number; items: TaskActivity[] }) {
  const [open, setOpen] = useState(false);
  const until = items.at(-1)?.createdAt;

  return (
    <>
      <Event icon={<span className="size-1.5 rounded-full bg-faint" />}>
        <button
          type="button"
          aria-expanded={open}
          className="-ml-2 inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-left transition-colors hover:bg-fg/[0.06] hover:text-fg"
          onClick={() => setOpen((value) => !value)}
        >
          <span className="font-medium text-fg">
            {open ? "Hide" : "Show"} {items.length} updates
          </span>
          <ChevronDown
            width={12}
            height={12}
            className={`text-faint transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
        {!open && until && <span className="ml-1 text-faint">up to {timeAgo(until)}</span>}
      </Event>
      {open && items.map((item) => <ActivityItem key={item.id} taskId={taskId} item={item} />)}
    </>
  );
}

function ActivityItem({ taskId, item }: { taskId: number; item: TaskActivity }) {
  const remove = useDeleteTaskActivity();
  const toast = useToast();

  if (item.kind === "status") {
    const status = item.value as TaskStatus;
    return (
      <Event icon={<TaskStatusIcon status={status} size={13} />}>
        <span className="font-medium text-fg">{item.authorName}</span> moved this to{" "}
        <span className="font-medium text-fg">{TASK_STATUS_LABELS[status] ?? item.value}</span>
        <Time at={item.createdAt} />
      </Event>
    );
  }

  if (item.kind === "blocker") {
    const added = item.value === "add";
    return (
      <Event icon={<TaskStatusIcon status="blocked" size={13} />}>
        <span className="font-medium text-fg">{item.authorName}</span>{" "}
        {added ? "marked this as blocked by" : "removed the blocker"}{" "}
        <span className="font-medium text-fg">{item.body}</span>
        <Time at={item.createdAt} />
      </Event>
    );
  }

  if (item.kind === "member") {
    const added = item.value === "add";
    return (
      <Event icon={<span className="size-1.5 rounded-full bg-faint" />}>
        <span className="font-medium text-fg">{item.authorName}</span> {added ? "added" : "removed"}{" "}
        <span className="font-medium text-fg">{item.body}</span>{" "}
        {added ? "to this task" : "from this task"}
        <Time at={item.createdAt} />
      </Event>
    );
  }

  return (
    <li className="group flex gap-3">
      <Avatar name={item.authorName} src={item.authorAvatar} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span className="font-medium">{item.authorName}</span>
          <span className="text-faint" title={dateTimeLabel(item.createdAt)}>
            {timeAgo(item.createdAt)}
          </span>
          {item.health && <HealthBadge health={item.health as Health} compact />}
          {item.canDelete && (
            <button
              type="button"
              aria-label="Delete update"
              className="ml-auto text-faint pointer-fine:opacity-0 transition-[opacity,color] group-hover:opacity-100 hover:text-rose-600 focus-visible:opacity-100"
              disabled={remove.isPending}
              onClick={() => {
                if (!confirm("Delete this comment?")) return;
                remove.mutate(
                  { id: taskId, activityId: item.id },
                  { onError: (cause) => toast({ message: cause.message, tone: "error" }) },
                );
              }}
            >
              <Trash width={13} height={13} />
            </button>
          )}
        </div>
        <p className="mt-1 text-[13px] leading-6 break-words whitespace-pre-wrap text-fg/90">
          {item.body}
        </p>
      </div>
    </li>
  );
}
