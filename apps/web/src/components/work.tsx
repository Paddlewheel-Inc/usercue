import {
  HEALTH_META,
  HEALTH_VALUES,
  type Health,
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  type TaskPriority,
  type TaskStatus,
} from "@usercue/shared";
import { type DragEvent, type FormEvent, type ReactNode, useRef, useState } from "react";
import { Link } from "wouter";
import type { Task } from "../lib/api";
import { useUpdateTask } from "../lib/workQueries";
import { AutoTextarea } from "./AutoTextarea";
import { MediaButton, useMediaUpload } from "./MediaUpload";
import { Select } from "./Select";
import { Avatar, ErrorText, TagChip, useToast } from "./ui";

const DUE = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });

export function dueLabel(date: string): string {
  return DUE.format(new Date(`${date}T00:00:00`));
}

const STATUS_TONE: Record<TaskStatus, string> = {
  todo: "text-faint",
  in_progress: "text-amber-500",
  blocked: "text-rose-500",
  done: "text-accent",
  cancelled: "text-faint",
};

export function TaskStatusIcon({ status, size = 14 }: { status: TaskStatus; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${STATUS_TONE[status]}`}
    >
      <circle cx="8" cy="8" r="5.75" />
      {status === "in_progress" && <path d="M8 4.25a3.75 3.75 0 0 1 0 7.5z" fill="currentColor" />}
      {status === "blocked" && <path d="M5.5 8h5" />}
      {status === "done" && (
        <>
          <circle cx="8" cy="8" r="5.75" fill="currentColor" />
          <path d="m5.5 8.2 1.7 1.7 3.3-3.6" stroke="var(--bg)" />
        </>
      )}
      {status === "cancelled" && <path d="m6 6 4 4M10 6l-4 4" />}
    </svg>
  );
}

const PRIORITY_BARS: Record<TaskPriority, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  urgent: 4,
};

export function PriorityMark({
  priority,
  showEmpty = false,
}: {
  priority: TaskPriority;
  showEmpty?: boolean;
}) {
  const bars = PRIORITY_BARS[priority];
  if (bars === 0 && !showEmpty) return null;
  return (
    <span
      role="img"
      aria-label={`${TASK_PRIORITY_LABELS[priority]} priority`}
      className={`flex h-3.5 shrink-0 items-end gap-px ${priority === "urgent" ? "text-rose-500" : "text-muted"}`}
    >
      {[1, 2, 3, 4].map((level) => (
        <span
          key={level}
          className="w-[3px] rounded-[1px] bg-current"
          style={{ height: `${level * 25}%`, opacity: level <= bars ? 1 : 0.22 }}
        />
      ))}
    </span>
  );
}

export function HealthDot({ health }: { health: Health }) {
  return (
    <span
      className="size-2 shrink-0 rounded-full"
      style={{ background: HEALTH_META[health].hex }}
    />
  );
}

export const TASK_STATUS_OPTIONS = TASK_STATUSES.map((value) => ({
  value,
  label: TASK_STATUS_LABELS[value],
  icon: <TaskStatusIcon status={value} />,
}));
export const TASK_PRIORITY_OPTIONS = TASK_PRIORITIES.map((value) => ({
  value,
  label: value === "none" ? "No priority" : TASK_PRIORITY_LABELS[value],
  icon: <PriorityMark priority={value} showEmpty />,
}));
export const HEALTH_OPTIONS = HEALTH_VALUES.map((value) => ({
  value,
  label: HEALTH_META[value].label,
  icon: <HealthDot health={value} />,
}));

export function personOptions(
  staff: { id: number; name: string; avatarUrl: string | null }[],
  empty: string,
) {
  return [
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
}

const OVERLAP_CUT =
  "radial-gradient(circle at calc(100% + 6px) 50%, transparent 11px, #000 11.75px)";

export function MemberStack({
  people,
  max = 3,
}: {
  people: { id: number; name: string; avatarUrl: string | null }[];
  max?: number;
}) {
  if (people.length === 0) {
    return <span className="size-5 shrink-0 rounded-full border border-dashed border-faint/40" />;
  }
  const shown = people.slice(0, max);
  const more = people.length - shown.length;
  return (
    <span className="flex shrink-0 -space-x-1" title={people.map((p) => p.name).join(", ")}>
      {shown.map((person, index) => (
        <span
          key={person.id}
          className="flex size-5 shrink-0 rounded-full"
          style={
            index < shown.length - 1 || more > 0
              ? { maskImage: OVERLAP_CUT, WebkitMaskImage: OVERLAP_CUT }
              : undefined
          }
        >
          <Avatar name={person.name} src={person.avatarUrl} size="sm" />
        </span>
      ))}
      {more > 0 && (
        <span className="inline-flex size-5 items-center justify-center rounded-full bg-fg/[0.12] text-[9px] text-muted">
          +{more}
        </span>
      )}
    </span>
  );
}

export const HEALTH_CHOICES: { value: Health | ""; label: string; icon: ReactNode }[] = [
  {
    value: "",
    label: "No health",
    icon: <span className="size-2 shrink-0 rounded-full border border-faint" />,
  },
  ...HEALTH_OPTIONS,
];

export function HealthBadge({ health, compact = false }: { health: Health; compact?: boolean }) {
  const meta = HEALTH_META[health];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium ${
        compact ? "h-5 px-2 text-[10px]" : "h-6 px-2.5 text-[11px]"
      }`}
      style={{ background: `${meta.hex}1f`, color: meta.hex }}
    >
      <span className="size-1.5 rounded-full" style={{ background: meta.hex }} />
      {meta.label}
    </span>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-full bg-hover p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          aria-label={option.icon ? option.label : undefined}
          title={option.icon ? option.label : undefined}
          onClick={() => onChange(option.value)}
          className={`inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-[12px] transition-[background-color,color,box-shadow] ${
            option.value === value ? "bg-fg/[0.1] font-medium text-fg" : "text-muted hover:text-fg"
          }`}
        >
          {option.icon}
          {!option.icon && option.label}
        </button>
      ))}
    </div>
  );
}

export function ProgressRing({
  done,
  total,
  size = 14,
}: {
  done: number;
  total: number;
  size?: number;
}) {
  const radius = 5.5;
  const circumference = 2 * Math.PI * radius;
  const fraction = total ? done / total : 0;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      strokeWidth="2"
      aria-hidden="true"
      className="shrink-0 -rotate-90"
    >
      <circle cx="8" cy="8" r={radius} stroke="currentColor" opacity="0.2" />
      <circle
        cx="8"
        cy="8"
        r={radius}
        stroke={done === total && total > 0 ? "var(--accent)" : "currentColor"}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - fraction)}
      />
    </svg>
  );
}

function PriorityPicker({ task }: { task: Task }) {
  const update = useUpdateTask();
  const toast = useToast();
  return (
    <span
      className={
        task.priority === "none"
          ? "pointer-fine:opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100"
          : undefined
      }
    >
      <Select
        bare
        label="Priority"
        value={task.priority}
        options={TASK_PRIORITY_OPTIONS}
        onChange={(priority: TaskPriority) =>
          update.mutate(
            { id: task.id, priority },
            { onError: (e) => toast({ message: e.message, tone: "error" }) },
          )
        }
      />
    </span>
  );
}

function StatusPicker({ task }: { task: Task }) {
  const update = useUpdateTask();
  const toast = useToast();
  return (
    <Select
      bare
      label="Status"
      value={task.status}
      options={TASK_STATUS_OPTIONS}
      onChange={(status: TaskStatus) =>
        update.mutate(
          { id: task.id, status },
          { onError: (e) => toast({ message: e.message, tone: "error" }) },
        )
      }
    />
  );
}

function DueText({ task }: { task: Task }) {
  if (!task.dueDate) return null;
  return (
    <span
      className={`shrink-0 text-[11px] tabular-nums ${
        task.overdue ? "font-medium text-rose-500" : "text-faint"
      }`}
    >
      {dueLabel(task.dueDate)}
    </span>
  );
}

function SubtaskProgress({ task }: { task: Task }) {
  if (task.subtasks.total === 0) return null;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-[11px] text-faint tabular-nums"
      title={`${task.subtasks.done} of ${task.subtasks.total} sub-tasks done`}
    >
      <ProgressRing done={task.subtasks.done} total={task.subtasks.total} size={13} />
      {task.subtasks.done}/{task.subtasks.total}
    </span>
  );
}

function TaskTagList({ tags, max }: { tags: Task["tags"]; max: number }) {
  if (tags.length === 0) return null;
  const more = tags.length - max;
  return (
    <span
      className="flex min-w-0 shrink-0 items-center gap-1"
      title={tags.map((tag) => tag.name).join(", ")}
    >
      {tags.slice(0, max).map((tag) => (
        <span key={tag.id} className="flex max-w-24">
          <TagChip name={tag.name} color={tag.color} size="sm" />
        </span>
      ))}
      {more > 0 && <span className="text-[10px] text-faint tabular-nums">+{more}</span>}
    </span>
  );
}

export function TaskRow({
  task,
  active = false,
  compact = false,
}: {
  task: Task;
  active?: boolean;
  compact?: boolean;
}) {
  const finished = task.status === "done" || task.status === "cancelled";
  return (
    <div
      className={`group flex h-10 items-center gap-1 rounded-xl pr-3 pl-1.5 transition-colors ${
        active ? "bg-hover" : "hover:bg-hover/60"
      }`}
    >
      <StatusPicker task={task} />
      <Link
        href={`/admin/tasks/${task.id}`}
        className="flex h-full min-w-0 flex-1 items-center gap-2 pl-1.5"
      >
        {task.parentTitle && !compact && (
          <span className="hidden max-w-40 shrink-0 truncate text-[12px] text-faint sm:inline">
            {task.parentTitle} ›
          </span>
        )}
        <span
          className={`min-w-0 truncate text-[13px] ${
            finished ? "text-faint line-through" : "font-medium"
          }`}
        >
          {task.title}
        </span>
        <span className={compact ? "contents" : "contents sm:hidden"}>
          <TaskTagList tags={task.tags} max={1} />
        </span>
        {!compact && (
          <span className="hidden sm:contents">
            <TaskTagList tags={task.tags} max={3} />
          </span>
        )}
        <SubtaskProgress task={task} />
        {task.openBlockers > 0 && !compact && (
          <span className="hidden shrink-0 text-[11px] font-medium whitespace-nowrap text-rose-500 sm:inline">
            Waiting on {task.openBlockers}
          </span>
        )}
      </Link>
      <div className="flex shrink-0 items-center gap-2.5">
        {task.health && !compact && (
          <span title={HEALTH_META[task.health as Health].label}>
            <HealthDot health={task.health as Health} />
          </span>
        )}
        <PriorityPicker task={task} />
        <DueText task={task} />
        <MemberStack people={task.members} max={compact ? 1 : 3} />
      </div>
    </div>
  );
}

export const TASK_DRAG_TYPE = "application/x-usercue-task";

export function TaskCard({ task }: { task: Task }) {
  const [dragging, setDragging] = useState(false);

  function onDragStart(event: DragEvent) {
    event.dataTransfer.setData(TASK_DRAG_TYPE, String(task.id));
    event.dataTransfer.effectAllowed = "move";
    setDragging(true);
  }

  return (
    <Link
      href={`/admin/tasks/${task.id}`}
      draggable
      onDragStart={onDragStart}
      onDragEnd={() => setDragging(false)}
      className={`group flex flex-col gap-2.5 rounded-xl bg-raised p-3 transition-[opacity,transform] hover:bg-hover active:scale-[0.99] ${
        dragging ? "opacity-40" : ""
      }`}
    >
      <div className="flex flex-col gap-0.5">
        {task.parentTitle && (
          <span className="truncate text-[11px] text-faint">{task.parentTitle}</span>
        )}
        <span
          className={`line-clamp-3 text-[13px] leading-5 font-medium ${
            task.status === "done" || task.status === "cancelled" ? "text-faint line-through" : ""
          }`}
        >
          {task.title}
        </span>
      </div>
      <TaskTagList tags={task.tags} max={2} />
      <div className="flex items-center gap-2.5">
        <PriorityMark priority={task.priority} />
        {task.health && <HealthDot health={task.health as Health} />}
        <DueText task={task} />
        <SubtaskProgress task={task} />
        {task.openBlockers > 0 && (
          <span className="shrink-0 text-[11px] font-medium text-rose-500">
            Waiting on {task.openBlockers}
          </span>
        )}
        <span className="ml-auto">
          <MemberStack people={task.members} max={2} />
        </span>
      </div>
    </Link>
  );
}

export function CommentComposer({
  label,
  placeholder,
  status,
  health,
  pending,
  error,
  maxLength,
  onSubmit,
}: {
  label: string;
  placeholder: string;
  status: TaskStatus;
  health: Health | "";
  pending: boolean;
  error: Error | null;
  maxLength: number;
  onSubmit: (
    body: string,
    changes: { status?: TaskStatus; health?: Health | "" },
    done: () => void,
  ) => void;
}) {
  const [body, setBody] = useState("");
  const [nextStatus, setNextStatus] = useState<TaskStatus | null>(null);
  const [nextHealth, setNextHealth] = useState<Health | "" | null>(null);
  const shownStatus = nextStatus ?? status;
  const shownHealth = nextHealth ?? health;
  const input = useRef<HTMLTextAreaElement>(null);
  const media = useMediaUpload({ input, maxLength, onInsert: setBody });
  const ready = body.trim().length > 0 && !pending && !media.busy;

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!ready) return;
    const changes: { status?: TaskStatus; health?: Health | "" } = {};
    if (nextStatus !== null && nextStatus !== status) changes.status = nextStatus;
    if (nextHealth !== null && nextHealth !== health) changes.health = nextHealth;
    onSubmit(body.trim(), changes, () => {
      setBody("");
      setNextStatus(null);
      setNextHealth(null);
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col rounded-2xl bg-hover/60 p-2">
      <AutoTextarea
        inputRef={input}
        aria-label={label}
        placeholder={placeholder}
        value={body}
        maxLength={maxLength}
        className="min-h-12 w-full bg-transparent px-2.5 py-2 text-[13px] leading-6 outline-none placeholder:text-faint"
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
        }}
        {...media.handlers}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex min-w-0 items-center gap-1">
          <MediaButton busy={media.busy} onPick={media.add} />
          <div className="w-36">
            <Select
              quiet
              label="Status"
              value={shownStatus}
              options={TASK_STATUS_OPTIONS}
              onChange={(value: TaskStatus) => setNextStatus(value)}
            />
          </div>
          <div className="w-36">
            <Select
              quiet
              label="Health"
              value={shownHealth}
              options={HEALTH_CHOICES}
              onChange={(value: Health | "") => setNextHealth(value)}
            />
          </div>
        </div>
        <button type="submit" className="btn-primary h-8" disabled={!ready}>
          Comment
        </button>
      </div>
      {(error ?? media.error) && (
        <div className="px-2.5 pt-1.5 pb-1">
          <ErrorText error={error ?? media.error} />
        </div>
      )}
    </form>
  );
}
