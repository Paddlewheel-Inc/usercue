import { expect, test } from "bun:test";
import { addDays, timelineBar, timelineStart } from "./taskTimeline";

const at = (date: string) => Date.parse(`${date}T12:00:00Z`) / 1000;
const FROM = "2026-12-20";

test("the timeline opens on the Sunday before last", () => {
  expect(timelineStart("2026-12-30")).toBe(FROM);
  expect(timelineStart("2026-12-27")).toBe(FROM);
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
});

test("a bar runs from the day a task was created to the day it is due", () => {
  const bar = timelineBar({ createdAt: at("2026-12-22"), dueDate: "2026-12-24" }, FROM);
  expect(bar).toEqual({ left: 2, days: 3 });
});

test("bars are cut at the edges and left out when they don't reach the weeks shown", () => {
  const long = { createdAt: at("2026-11-01"), dueDate: "2027-03-01" };
  expect(timelineBar(long, FROM)).toEqual({ left: 0, days: 35 });
  expect(timelineBar({ createdAt: at("2026-12-01"), dueDate: "2026-12-19" }, FROM)).toBeNull();
  expect(timelineBar({ createdAt: at("2027-01-24"), dueDate: "2027-02-01" }, FROM)).toBeNull();
  expect(timelineBar({ createdAt: at("2026-12-22"), dueDate: null }, FROM)).toBeNull();
});

test("a task due before it was created shows as one day", () => {
  const bar = timelineBar({ createdAt: at("2026-12-28"), dueDate: "2026-12-23" }, FROM);
  expect(bar).toEqual({ left: 3, days: 1 });
});
