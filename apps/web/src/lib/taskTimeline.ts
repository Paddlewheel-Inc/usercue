import { todayDateOnly } from "@usercue/shared";

const DAY_MS = 86_400_000;
export const TIMELINE_DAYS = 35;

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

export function addDays(date: string, days: number): string {
  return todayDateOnly(new Date((dayNumber(date) + days) * DAY_MS));
}

export function timelineStart(today: string): string {
  return addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay() - 7);
}

export function dayOffset(from: string, date: string): number {
  return dayNumber(date) - dayNumber(from);
}

export function timelineBar(task: { createdAt: number; dueDate: string | null }, from: string) {
  if (!task.dueDate) return null;
  const end = dayOffset(from, task.dueDate) + 1;
  const start = Math.min(dayOffset(from, todayDateOnly(new Date(task.createdAt * 1000))), end - 1);
  if (end <= 0 || start >= TIMELINE_DAYS) return null;
  const left = Math.max(0, start);
  return { left, days: Math.min(TIMELINE_DAYS, end) - left };
}
