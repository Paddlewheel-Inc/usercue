import { STATUS_PAGE_LIMITS } from "@usercue/shared";

type Day = { day: string; checks: number; up: number };

const label = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function lastDays(count: number): string[] {
  const today = new Date();
  const base = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Array.from({ length: count }, (_, index) =>
    new Date(base - (count - 1 - index) * 86_400_000).toISOString().slice(0, 10),
  );
}

function tone(day: Day | undefined): string {
  if (!day || day.checks === 0) return "bg-fg/[0.08]";
  const ratio = day.up / day.checks;
  if (ratio >= 0.995) return "bg-emerald-500";
  if (ratio >= 0.9) return "bg-amber-400";
  return "bg-rose-500";
}

function describe(date: string, day: Day | undefined): string {
  const when = label.format(new Date(`${date}T00:00:00Z`));
  if (!day || day.checks === 0) return `${when}: no checks`;
  const percent = Math.round((day.up / day.checks) * 1000) / 10;
  return `${when}: ${percent}% up, ${day.checks} ${day.checks === 1 ? "check" : "checks"}`;
}

export function UptimeBars({ days, label }: { days: Day[]; label: string }) {
  const byDay = new Map(days.map((day) => [day.day, day]));
  const dates = lastDays(STATUS_PAGE_LIMITS.days);
  const recent = dates.length - 30;
  return (
    <div className="flex h-7 items-stretch gap-[2px]" role="img" aria-label={label}>
      {dates.map((date, index) => {
        const day = byDay.get(date);
        return (
          <span
            key={date}
            title={describe(date, day)}
            className={`min-w-[2px] flex-1 rounded-[2px] ${tone(day)} ${index < recent ? "max-[640px]:hidden" : ""}`}
          />
        );
      })}
    </div>
  );
}
