import { useState } from "react";
import { Link } from "wouter";
import type { ChangelogEntry } from "../lib/api";
import { shortDate } from "../lib/format";
import { ChevronLeft, ChevronRight } from "./icons";

const MONTH = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });
const FULL = new Intl.DateTimeFormat("en", { month: "long", day: "numeric", year: "numeric" });
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
const entryDate = (entry: ChangelogEntry) =>
  new Date((entry.publishedAt ?? entry.createdAt) * 1000);

export function ChangelogCalendar({ entries }: { entries: ChangelogEntry[] }) {
  const [view, setView] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const shift = (months: number) =>
    setView((current) => new Date(current.getFullYear(), current.getMonth() + months, 1));

  const inMonth = entries
    .filter((entry) => {
      const date = entryDate(entry);
      return date.getFullYear() === view.getFullYear() && date.getMonth() === view.getMonth();
    })
    .sort((a, b) => entryDate(a).getTime() - entryDate(b).getTime());
  const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const weeks = Math.ceil((view.getDay() + days) / 7);
  const cells = Array.from(
    { length: weeks * 7 },
    (_, index) => new Date(view.getFullYear(), view.getMonth(), 1 - view.getDay() + index),
  );
  const today = dayKey(new Date());

  return (
    <section aria-label="Release calendar" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 aria-live="polite" className="text-[15px] font-semibold tracking-tight">
          {MONTH.format(view)}
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="btn-quiet h-7 px-3 text-[12px]"
            onClick={() => setView(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Previous month"
            className="inline-flex size-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-hover hover:text-fg"
            onClick={() => shift(-1)}
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            aria-label="Next month"
            className="inline-flex size-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-hover hover:text-fg"
            onClick={() => shift(1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>

      <div className="card hidden overflow-hidden sm:block">
        <div className="grid grid-cols-7">
          {WEEKDAYS.map((day) => (
            <span key={day} className="px-2.5 py-2 text-[11px] font-medium text-faint">
              {day}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-px bg-line pt-px">
          {cells.map((date) => {
            const key = dayKey(date);
            const outside = date.getMonth() !== view.getMonth();
            return (
              <div
                key={key}
                className="flex min-h-24 min-w-0 flex-col gap-1 bg-surface p-1.5"
                aria-current={key === today ? "date" : undefined}
              >
                <time
                  dateTime={`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`}
                  aria-label={FULL.format(date)}
                  className={`grid size-6 place-items-center rounded-full text-[12px] tabular-nums ${
                    key === today
                      ? "bg-accent font-semibold text-white"
                      : outside
                        ? "text-faint/60"
                        : "text-muted"
                  }`}
                >
                  {date.getDate()}
                </time>
                {inMonth
                  .filter((entry) => dayKey(entryDate(entry)) === key)
                  .map((entry) => (
                    <Link
                      key={entry.id}
                      href={`/changelog/${entry.id}`}
                      title={entry.title || "Untitled update"}
                      className={`truncate rounded-lg px-1.5 py-1 text-[12px] font-medium transition-colors ${
                        entry.publicationStatus === "scheduled"
                          ? "bg-hover text-muted hover:text-fg"
                          : "bg-accent-soft text-accent-text hover:brightness-110"
                      }`}
                    >
                      {entry.title || "Untitled update"}
                    </Link>
                  ))}
              </div>
            );
          })}
        </div>
      </div>

      {inMonth.length > 0 && (
        <ul className="card sm:hidden">
          {inMonth.map((entry) => (
            <li key={entry.id} className="border-b last:border-0">
              <Link
                href={`/changelog/${entry.id}`}
                className="flex items-baseline gap-3 px-3.5 py-3 text-[13px] transition-colors hover:bg-hover"
              >
                <span className="w-12 shrink-0 text-[12px] text-muted tabular-nums">
                  {shortDate(entry.publishedAt ?? entry.createdAt)}
                </span>
                <span className="min-w-0 flex-1 font-medium">
                  {entry.title || "Untitled update"}
                </span>
                {entry.publicationStatus === "scheduled" && (
                  <span className="text-[11px] text-faint">Scheduled</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {inMonth.length === 0 && (
        <p className="text-center text-[12px] text-faint">No updates this month.</p>
      )}
    </section>
  );
}
