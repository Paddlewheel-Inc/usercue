import { isOpenTask, todayDateOnly } from "@usercue/shared";
import { useState } from "react";
import { Link } from "wouter";
import type { Task } from "../lib/api";
import { addDays, dayOffset, TIMELINE_DAYS, timelineBar, timelineStart } from "../lib/taskTimeline";
import { ChevronLeft, ChevronRight } from "./icons";
import { dueLabel, TaskStatusIcon } from "./work";

const WEEKS = TIMELINE_DAYS / 7;
const SHIFT_DAYS = 28;
const percent = (days: number) => `${(days / TIMELINE_DAYS) * 100}%`;

function barTone(task: Task) {
  if (!isOpenTask(task.status)) return "bg-fg/[0.12]";
  return task.overdue ? "bg-rose-500/70" : "bg-accent";
}

export function TaskTimeline({ tasks }: { tasks: Task[] }) {
  const today = todayDateOnly();
  const [from, setFrom] = useState(() => timelineStart(today));
  const rows = tasks
    .flatMap((task) => {
      const bar = timelineBar(task, from);
      return bar && task.dueDate ? [{ task, bar, dueDate: task.dueDate }] : [];
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const undated = tasks.filter((task) => !task.dueDate).length;
  const now = dayOffset(from, today);

  return (
    <section aria-label="Timeline" className="flex flex-col gap-3">
      <div className="flex items-center justify-between px-3">
        <h2 aria-live="polite" className="text-[13px] font-medium">
          {dueLabel(from)} to {dueLabel(addDays(from, TIMELINE_DAYS - 1))}
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="btn-quiet h-7 px-3 text-[12px]"
            onClick={() => setFrom(timelineStart(today))}
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Earlier weeks"
            className="inline-flex size-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-hover hover:text-fg"
            onClick={() => setFrom(addDays(from, -SHIFT_DAYS))}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            aria-label="Later weeks"
            className="inline-flex size-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-hover hover:text-fg"
            onClick={() => setFrom(addDays(from, SHIFT_DAYS))}
          >
            <ChevronRight />
          </button>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="relative">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-3 left-32 sm:left-60"
          >
            {Array.from({ length: WEEKS }, (_, week) => (
              <span
                key={week}
                className="absolute inset-y-0 border-l pl-1.5 text-[11px] text-faint tabular-nums"
                style={{ left: percent(week * 7) }}
              >
                {dueLabel(addDays(from, week * 7))}
              </span>
            ))}
            {now >= 0 && now < TIMELINE_DAYS && (
              <span
                className="absolute top-5 bottom-0 w-px bg-accent"
                style={{ left: percent(now + 0.5) }}
              />
            )}
          </div>
          <ul className="flex flex-col pt-6">
            {rows.map(({ task, bar, dueDate }) => (
              <li key={task.id}>
                <Link
                  href={`/admin/tasks/${task.id}`}
                  title={`${task.title}, due ${dueLabel(dueDate)}`}
                  className="flex h-9 items-center rounded-xl px-3 transition-colors hover:bg-hover/60"
                >
                  <span className="flex w-29 shrink-0 items-center gap-2 pr-3 sm:w-57">
                    <TaskStatusIcon status={task.status} />
                    <span className="min-w-0 truncate text-[13px] font-medium">{task.title}</span>
                    <span
                      className={`ml-auto shrink-0 text-[11px] tabular-nums max-sm:sr-only ${
                        task.overdue ? "font-medium text-rose-500" : "text-faint"
                      }`}
                    >
                      {dueLabel(dueDate)}
                    </span>
                  </span>
                  <span className="relative h-full min-w-0 flex-1">
                    <span
                      className={`absolute top-1/2 h-2.5 min-w-1.5 -translate-y-1/2 rounded-full ${barTone(task)}`}
                      style={{ left: percent(bar.left), width: percent(bar.days) }}
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {rows.length === 0 && (
        <p className="py-10 text-center text-[12px] text-faint">Nothing due around these weeks.</p>
      )}
      {undated > 0 && (
        <p className="px-3 text-[12px] text-faint">
          {undated === 1
            ? "1 task without a due date isn't shown."
            : `${undated} tasks without a due date aren't shown.`}
        </p>
      )}
    </section>
  );
}
