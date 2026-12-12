import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { windowMinutes } from "@usercue/shared";
import { env } from "./env";
import {
  isTimeZone,
  parseUpdateStatus,
  pendingRequests,
  readUpdateStatus,
  runningVersion,
  updateMode,
  writeCheckRequest,
  writeScheduleRequest,
  writeUpdateRequest,
} from "./updates";

const SCRIPT_OUTPUT = `{
  "schema": 1,
  "checkedAt": "2026-12-09T20:07:16Z",
  "running": "v1.4.2",
  "latest": {"version": "v1.4.3", "publishedAt": null, "notesUrl": "https://github.com/Paddlewheel-Inc/usercue/releases/tag/v1.4.3"},
  "nextMajor": {"version": "v2.0.0", "publishedAt": "2027-01-04T09:00:00Z", "notesUrl": "https://github.com/Paddlewheel-Inc/usercue/releases/tag/v2.0.0"},
  "state": "idle",
  "step": null,
  "schedule": {"enabled": true, "start": "02:00", "end": "03:00", "timeZone": "Europe/London", "supported": false, "reason": "not_official"},
  "last": {"from": "v1.4.1", "to": "v1.4.2", "result": "rolled_back", "at": "2026-12-09T02:41:00Z", "reason": null}
}
`;

let dir = "";
const savedPlan = process.env.USERCUE_PLAN_FILE;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "usercue-control-"));
  mkdirSync(join(dir, "status"));
  mkdirSync(join(dir, "requests"));
  env.controlDir = dir;
  delete process.env.USERCUE_PLAN_FILE;
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  env.controlDir = "";
  if (savedPlan === undefined) delete process.env.USERCUE_PLAN_FILE;
  else process.env.USERCUE_PLAN_FILE = savedPlan;
});

test("the update script's status file is understood", () => {
  const status = parseUpdateStatus(SCRIPT_OUTPUT);
  expect(status?.running).toBe("v1.4.2");
  expect(status?.latest?.version).toBe("v1.4.3");
  expect(status?.nextMajor?.publishedAt).toBe("2027-01-04T09:00:00Z");
  expect(status?.schedule).toEqual({
    enabled: true,
    start: "02:00",
    end: "03:00",
    timeZone: "Europe/London",
    supported: false,
    reason: "not_official",
  });
  expect(status?.last?.result).toBe("rolled_back");
});

test("a status file written while an update downloads is understood", () => {
  const status = parseUpdateStatus(
    JSON.stringify({ ...JSON.parse(SCRIPT_OUTPUT), state: "updating", step: "downloading" }),
  );
  expect(status?.state).toBe("updating");
  expect(status?.step).toBe("downloading");
});

test("a status file that doesn't match the script's format reads as nothing", () => {
  const good = JSON.parse(SCRIPT_OUTPUT);
  for (const bad of [
    "not json",
    JSON.stringify({ ...good, schema: 2 }),
    JSON.stringify({ ...good, running: "$(id)" }),
    JSON.stringify({ ...good, latest: { ...good.latest, notesUrl: "https://evil.example/x" } }),
    JSON.stringify({ ...good, schedule: { ...good.schedule, start: "25:00" } }),
  ]) {
    expect(parseUpdateStatus(bad)).toBeNull();
  }
});

test("every result the script records is accepted", () => {
  const good = JSON.parse(SCRIPT_OUTPUT);
  for (const result of [
    "ok",
    "rolled_back",
    "restore_failed",
    "image_unavailable",
    "no_space",
    "backup_failed",
    "restored",
    "interrupted",
  ]) {
    expect(
      parseUpdateStatus(JSON.stringify({ ...good, last: { ...good.last, result } })),
    ).not.toBeNull();
  }
});

test("windows are measured across midnight", () => {
  expect(windowMinutes("02:00", "03:00")).toBe(60);
  expect(windowMinutes("23:00", "01:00")).toBe(120);
  expect(windowMinutes("02:00", "02:00")).toBe(0);
});

test("the mode is manual without a control folder, managed with a status file, hosted with a plan", () => {
  env.controlDir = "";
  expect(updateMode()).toBe("manual");
  env.controlDir = dir;
  expect(updateMode()).toBe("manual");
  writeFileSync(join(dir, "status", "status.json"), SCRIPT_OUTPUT);
  expect(updateMode()).toBe("managed");
  expect(readUpdateStatus()?.running).toBe("v1.4.2");
  process.env.USERCUE_PLAN_FILE = "/etc/usercue/plan.json";
  expect(updateMode()).toBe("hosted");
});

test("requests are written whole, in the script's format, and show as pending", () => {
  expect(pendingRequests()).toEqual({ update: null, schedule: false, check: false });
  const checkId = writeCheckRequest();
  expect(checkId).toMatch(/^[0-9a-f-]{36}$/);
  expect(writeCheckRequest()).toBeNull();
  const updateId = writeUpdateRequest("v1.4.3");
  expect(updateId).toMatch(/^[0-9a-f-]{36}$/);
  const id = writeScheduleRequest({
    enabled: true,
    start: "23:00",
    end: "01:00",
    timeZone: "Europe/London",
  });
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  expect(readFileSync(join(dir, "requests", "update"), "utf8")).toBe(
    `id=${updateId}\nversion=v1.4.3\n`,
  );
  expect(readFileSync(join(dir, "requests", "schedule"), "utf8")).toBe(
    `id=${id}\nenabled=true\nstart=23:00\nend=01:00\ntimezone=Europe/London\n`,
  );
  expect(readFileSync(join(dir, "requests", "check"), "utf8")).toBe(`id=${checkId}\n`);
  expect(readdirSync(join(dir, "requests")).sort()).toEqual(["check", "schedule", "update"]);
  expect(pendingRequests()).toEqual({ update: "v1.4.3", schedule: true, check: true });
});

test("the running version comes from the package", async () => {
  const { version } = await import("../../../package.json");
  expect(runningVersion()).toBe(`v${version}`);
});

test("isTimeZone accepts every zone name a server can report, and nothing else", () => {
  for (const zone of [
    "UTC",
    "Etc/UTC",
    "Europe/London",
    "Asia/Calcutta",
    "America/Argentina/Buenos_Aires",
  ]) {
    expect(isTimeZone(zone)).toBe(true);
  }
  for (const zone of ["Mars/Base", "../../etc/passwd", "Europe/London\nenabled=true", ""]) {
    expect(isTimeZone(zone)).toBe(false);
  }
});

test("only one Update now request can wait at a time", () => {
  expect(writeUpdateRequest("v1.4.3")).toMatch(/^[0-9a-f-]{36}$/);
  expect(writeUpdateRequest("v1.4.3")).toBeNull();
  expect(readdirSync(join(dir, "requests"))).toEqual(["update"]);
});

test("values a newer update script might write don't hide the status", () => {
  const good = JSON.parse(SCRIPT_OUTPUT);
  const id = "3f1c2b9e-1d4a-4c55-9a8e-2b7d6c5e4f30";
  const status = parseUpdateStatus(
    JSON.stringify({
      ...good,
      checkedAt: null,
      state: "<b>",
      step: "verifying",
      schedule: { ...good.schedule, timeZone: "Etc/Some Zone", reason: "on_a_boat" },
      last: { ...good.last, result: "<b>" },
      scheduleRequest: { id, result: "applied" },
      updateRequest: { id, result: "refused" },
      checkRequest: { id, result: "checked" },
      later: true,
    }),
  );
  expect(status).toMatchObject({
    checkedAt: null,
    state: "updating",
    step: null,
    schedule: { timeZone: "Etc/Some Zone", reason: "unknown" },
    last: { result: "unknown" },
    scheduleRequest: { id, result: "applied" },
    updateRequest: { id, result: "refused" },
    checkRequest: { id, result: "checked" },
  });
  expect(parseUpdateStatus(SCRIPT_OUTPUT)?.scheduleRequest).toBeNull();
  expect(parseUpdateStatus(SCRIPT_OUTPUT)?.checkRequest).toBeNull();
  expect(parseUpdateStatus(SCRIPT_OUTPUT)?.updateRequest).toBeNull();
  expect(
    parseUpdateStatus(JSON.stringify({ ...good, updateRequest: { id: "x", result: "maybe" } }))
      ?.updateRequest,
  ).toBeNull();
});
