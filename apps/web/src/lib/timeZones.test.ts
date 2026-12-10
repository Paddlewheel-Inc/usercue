import { expect, test } from "bun:test";
import { timeZoneLabel, timeZoneOptions } from "./timeZones";

const offsetOf = (label: string) => {
  const match = /^\(GMT([+-])(\d\d):(\d\d)\)/.exec(label);
  if (!match) throw new Error(`No offset in ${label}`);
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === "-" ? -minutes : minutes;
};

test("zones are named the way Windows names them, with their standard offset", () => {
  expect(timeZoneLabel("Etc/GMT+12")).toBe("(GMT-12:00) International Date Line West");
  expect(timeZoneLabel("Pacific/Marquesas")).toBe("(GMT-09:30) Marquesas Islands");
  expect(timeZoneLabel("Europe/London")).toBe(
    "(GMT+00:00) Greenwich Mean Time, Dublin, Edinburgh, Lisbon, London",
  );
  expect(timeZoneLabel("Asia/Kolkata")).toBe("(GMT+05:30) Chennai, Kolkata, Mumbai, New Delhi");
  expect(timeZoneLabel("America/New_York")).toBe("(GMT-05:00) Eastern Time (US & Canada)");
  expect(timeZoneLabel("Australia/Sydney")).toBe("(GMT+10:00) Canberra, Melbourne, Sydney");
  expect(timeZoneLabel("UTC")).toBe("(GMT+00:00) Coordinated Universal Time");
});

test("a zone outside the list is named after its city", () => {
  expect(timeZoneLabel("Europe/Dublin")).toBe("(GMT+00:00) Dublin");
  expect(timeZoneLabel("America/Indiana/Knox")).toBe("(GMT-06:00) Knox");
});

test("the list has every zone once, from GMT-12:00 to GMT+14:00", () => {
  const options = timeZoneOptions("Europe/London");
  expect(options.length).toBeGreaterThanOrEqual(140);
  expect(new Set(options.map((option) => option.value)).size).toBe(options.length);
  expect(options[0]?.label).toBe("(GMT-12:00) International Date Line West");
  expect(options.at(-1)?.label).toBe("(GMT+14:00) Kiritimati Island");
  const offsets = options.map((option) => offsetOf(option.label));
  expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
  expect(options.filter((option) => option.value === "Europe/London")).toHaveLength(1);
});

test("a zone outside the list is added once, in offset order", () => {
  const options = timeZoneOptions("Europe/Dublin");
  expect(options.filter((option) => option.value === "Europe/Dublin")).toEqual([
    { value: "Europe/Dublin", label: "(GMT+00:00) Dublin" },
  ]);
  const offsets = options.map((option) => offsetOf(option.label));
  expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
});

test("a zone the browser doesn't know keeps its own name", () => {
  expect(timeZoneLabel("Etc/Unknown")).toBe("Etc/Unknown");
  expect(timeZoneOptions("Etc/Unknown")).toContainEqual({
    value: "Etc/Unknown",
    label: "Etc/Unknown",
  });
});

test("older names for a zone get the same name and keep their value", () => {
  expect(timeZoneLabel("Asia/Calcutta")).toBe("(GMT+05:30) Chennai, Kolkata, Mumbai, New Delhi");
  expect(timeZoneLabel("Etc/UTC")).toBe("(GMT+00:00) Coordinated Universal Time");
  const options = timeZoneOptions("Asia/Calcutta");
  const india = options.filter((option) => option.label.includes("Kolkata"));
  expect(india).toEqual([
    { value: "Asia/Calcutta", label: "(GMT+05:30) Chennai, Kolkata, Mumbai, New Delhi" },
  ]);
  expect(
    timeZoneOptions("UTC").filter(
      (option) => option.label === "(GMT+00:00) Coordinated Universal Time",
    ),
  ).toEqual([{ value: "UTC", label: "(GMT+00:00) Coordinated Universal Time" }]);
});
