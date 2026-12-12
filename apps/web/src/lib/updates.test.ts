import { describe, expect, test } from "bun:test";
import type { UpdateLast, UpdateSchedule, UpdateStatus } from "@usercue/shared";
import {
  checkNotice,
  formatWindow,
  hourOptions,
  progressNote,
  progressPercent,
  progressPhase,
  progressSteps,
  requestState,
  resultText,
  scheduleFormChanged,
  scheduleFormStart,
  unsupportedText,
} from "./updates";

const schedule: UpdateSchedule = {
  enabled: true,
  start: "23:00",
  end: "01:00",
  timeZone: "Europe/London",
  supported: true,
  reason: null,
};

const last = (overrides: Partial<UpdateLast>): UpdateLast => ({
  from: "v1.4.2",
  to: "v1.4.3",
  result: "ok",
  at: "2026-12-09T12:41:00Z",
  reason: null,
  ...overrides,
});

const status = (overrides: Partial<UpdateStatus>): UpdateStatus => ({
  schema: 1,
  checkedAt: "2026-12-09T12:00:00Z",
  running: "v1.4.2",
  latest: null,
  nextMajor: null,
  state: "idle",
  step: null,
  schedule,
  scheduleRequest: null,
  updateRequest: null,
  checkRequest: null,
  last: null,
  ...overrides,
});

test("formatWindow shows the window and the zone's name", () => {
  expect(formatWindow(schedule)).toBe(
    "23:00 to 01:00 (GMT+00:00) Greenwich Mean Time, Dublin, Edinburgh, Lisbon, London",
  );
});

test("hourOptions lists 24 whole hours", () => {
  expect(hourOptions()).toHaveLength(24);
  expect(hourOptions()[0]).toBe("00:00");
  expect(hourOptions()[2]).toBe("02:00");
  expect(hourOptions()[23]).toBe("23:00");
});

describe("resultText", () => {
  test("explains each result in words", () => {
    expect(resultText(last({ result: "ok", from: "v1.4.1", to: "v1.4.2" }))).toBe(
      "Updated to v1.4.2 on 9 December 2026.",
    );
    expect(resultText(last({ result: "rolled_back" }))).toBe(
      "The update to v1.4.3 didn't start, so v1.4.2 was restored from the backup taken before it.",
    );
    expect(resultText(last({ result: "restore_failed" }))).toBe(
      "The update to v1.4.3 didn't start, and the backup didn't start either. Check logs/update.log in the UserCue folder on the server.",
    );
    expect(resultText(last({ result: "image_unavailable" }))).toBe(
      "v1.4.3 couldn't be downloaded, so nothing changed. The server tries again next time.",
    );
    expect(resultText(last({ result: "no_space" }))).toBe(
      "There wasn't enough disk space for a backup, so v1.4.3 wasn't installed.",
    );
    expect(resultText(last({ result: "backup_failed" }))).toBe(
      "The backup before updating to v1.4.3 failed, so nothing changed.",
    );
    expect(resultText(last({ result: "interrupted" }))).toBe(
      "The update to v1.4.3 was interrupted, so nothing changed.",
    );
    expect(resultText(last({ result: "restored", from: "v1.4.3", to: "v1.4.2" }))).toBe(
      "v1.4.2 was restored from a backup on 9 December 2026.",
    );
  });

  test("names the previous version generically when it isn't known", () => {
    expect(resultText(last({ result: "rolled_back", from: null }))).toBe(
      "The update to v1.4.3 didn't start, so the previous version was restored from the backup taken before it.",
    );
  });
});

test("unsupportedText explains why automatic updates are off", () => {
  expect(unsupportedText("no_systemd")).toBe(
    "This server doesn't use systemd, so updates can't be scheduled.",
  );
  expect(unsupportedText("not_a_release")).toBe(
    "This server runs a branch or a custom image, so it isn't updated automatically.",
  );
  expect(unsupportedText("not_official")).toBe(
    "This server installs UserCue from a fork or a mirror, so it isn't updated automatically.",
  );
});

describe("progressPhase", () => {
  const startedAt = Date.parse("2026-12-09T12:00:00Z");
  const base = {
    target: "v1.4.3",
    startedAt,
    now: startedAt + 1000,
    before: null,
    requestId: "3f1c2b9e-1d4a-4c55-9a8e-2b7d6c5e4f30",
  };

  test("waits until the server picks the request up", () => {
    expect(progressPhase({ ...base, reachable: true, running: "v1.4.2", status: status({}) })).toBe(
      "waiting",
    );
  });

  test("is updating while the server is unreachable or busy", () => {
    expect(progressPhase({ ...base, reachable: false, running: null, status: null })).toBe(
      "updating",
    );
    expect(
      progressPhase({
        ...base,
        reachable: true,
        running: "v1.4.2",
        status: status({ state: "updating", step: "backing_up" }),
      }),
    ).toBe("updating");
  });

  test("is downloading while the server pulls the new version", () => {
    expect(
      progressPhase({
        ...base,
        reachable: true,
        running: "v1.4.2",
        status: status({ state: "updating", step: "downloading" }),
      }),
    ).toBe("downloading");
  });

  test("is done once the new version answers", () => {
    expect(progressPhase({ ...base, reachable: true, running: "v1.4.3", status: null })).toBe(
      "done",
    );
  });

  test("fails when a result for this version arrives after the request", () => {
    expect(
      progressPhase({
        ...base,
        reachable: true,
        running: "v1.4.2",
        status: status({ last: last({ result: "rolled_back", at: "2026-12-09T12:03:00Z" }) }),
      }),
    ).toBe("failed");
  });

  test("ignores the result that was there before the request", () => {
    const earlier = last({ result: "image_unavailable", at: "2026-12-09T11:00:00Z" });
    expect(
      progressPhase({
        ...base,
        before: earlier,
        reachable: true,
        running: "v1.4.2",
        status: status({ last: earlier }),
      }),
    ).toBe("waiting");
  });

  test("notices a failure even when the server's clock is behind the browser's", () => {
    expect(
      progressPhase({
        ...base,
        before: last({ result: "ok", from: "v1.4.1", to: "v1.4.2", at: "2026-12-01T02:10:00Z" }),
        reachable: true,
        running: "v1.4.2",
        status: status({
          last: last({ result: "image_unavailable", at: "2026-12-09T11:59:50Z" }),
        }),
      }),
    ).toBe("failed");
  });

  test("is refused when the server turns down this request", () => {
    const refused = status({ updateRequest: { id: base.requestId, result: "refused" } });
    expect(progressPhase({ ...base, reachable: true, running: "v1.4.2", status: refused })).toBe(
      "refused",
    );
    expect(
      progressPhase({
        ...base,
        requestId: "other",
        reachable: true,
        running: "v1.4.2",
        status: refused,
      }),
    ).toBe("waiting");
    expect(progressPhase({ ...base, reachable: true, running: "v1.4.3", status: refused })).toBe(
      "done",
    );
  });

  test("is slow after 15 minutes without an answer", () => {
    expect(
      progressPhase({
        ...base,
        now: startedAt + 15 * 60_000 + 1,
        reachable: false,
        running: null,
        status: null,
      }),
    ).toBe("slow");
  });
});

describe("progressPercent", () => {
  test("waiting, slow and done have fixed values, and a failure has no bar", () => {
    expect(progressPercent("waiting", 5000)).toBe(5);
    expect(progressPercent("slow", 0)).toBe(90);
    expect(progressPercent("done", 0)).toBe(100);
    expect(progressPercent("failed", 0)).toBeNull();
    expect(progressPercent("refused", 0)).toBeNull();
  });

  test("the download moves from 10 towards 30 and stops there", () => {
    expect(progressPercent("downloading", 0)).toBe(10);
    const half = progressPercent("downloading", 30_000) ?? 0;
    expect(half).toBeGreaterThan(20);
    expect(half).toBeLessThan(30);
    expect(progressPercent("downloading", 10 * 60_000) ?? 31).toBeLessThanOrEqual(30);
  });

  test("the offline stretch moves from 30 towards 90 and stops there", () => {
    expect(progressPercent("updating", 0)).toBe(30);
    const twoMinutes = progressPercent("updating", 120_000) ?? 0;
    expect(twoMinutes).toBeGreaterThan(78);
    expect(twoMinutes).toBeLessThan(86);
    const hour = progressPercent("updating", 60 * 60_000) ?? 90;
    expect(hour).toBeGreaterThan(89);
    expect(hour).toBeLessThanOrEqual(90);
  });

  test("time before the phase started counts as its start", () => {
    expect(progressPercent("downloading", -5000)).toBe(10);
    expect(progressPercent("updating", -5000)).toBe(30);
  });
});

describe("progressSteps", () => {
  const states = (phase: Parameters<typeof progressSteps>[0]) =>
    progressSteps(phase).map((step) => step.state);

  test("names the three steps", () => {
    expect(progressSteps("waiting").map((step) => step.label)).toEqual([
      "Download",
      "Back up and install",
      "Start",
    ]);
  });

  test("marks the steps the page can see", () => {
    expect(states("waiting")).toEqual(["upcoming", "upcoming", "upcoming"]);
    expect(states("downloading")).toEqual(["current", "upcoming", "upcoming"]);
    expect(states("updating")).toEqual(["done", "current", "upcoming"]);
    expect(states("slow")).toEqual(["done", "current", "upcoming"]);
    expect(states("done")).toEqual(["done", "done", "done"]);
  });
});

test("a result or reason this page doesn't know still gets a sentence", () => {
  expect(resultText(last({ result: "unknown" }))).toBe(
    "The last update on 9 December 2026 ended in a way this page doesn't recognise. Details are in logs/update.log in the UserCue folder on the server.",
  );
  expect(unsupportedText("unknown")).toBe("This server can't update itself from here.");
});

describe("schedule form", () => {
  const off = { ...schedule, enabled: false, timeZone: "UTC" };

  test("starts from the browser's zone only when updates are off and the zone was never chosen", () => {
    expect(scheduleFormStart(off, "Europe/Paris")).toEqual({
      enabled: false,
      start: "23:00",
      end: "01:00",
      timeZone: "Europe/Paris",
    });
    expect(scheduleFormStart({ ...off, enabled: true }, "Europe/Paris").timeZone).toBe("UTC");
    expect(scheduleFormStart({ ...off, timeZone: "Europe/London" }, "Europe/Paris").timeZone).toBe(
      "Europe/London",
    );
  });

  test("counts as changed only once something differs from where the form started", () => {
    const start = scheduleFormStart(off, "Europe/Paris");
    expect(scheduleFormChanged(start, { ...start })).toBe(false);
    expect(scheduleFormChanged(start, { ...start, enabled: true })).toBe(true);
    expect(scheduleFormChanged(start, { ...start, end: "02:00" })).toBe(true);
    expect(scheduleFormChanged(start, { ...start, timeZone: "UTC" })).toBe(true);
  });
});

describe("requestState", () => {
  const id = "3f1c2b9e-1d4a-4c55-9a8e-2b7d6c5e4f30";

  test("waits while the request is on its way, then follows the server's answer", () => {
    expect(requestState({ pending: false, savedId: null, report: null })).toBe("none");
    expect(requestState({ pending: true, savedId: null, report: null })).toBe("waiting");
    expect(requestState({ pending: false, savedId: id, report: null })).toBe("waiting");
    expect(
      requestState({
        pending: false,
        savedId: id,
        report: { id: "older-request", result: "refused" },
      }),
    ).toBe("waiting");
    expect(requestState({ pending: false, savedId: id, report: { id, result: "applied" } })).toBe(
      "applied",
    );
    expect(requestState({ pending: false, savedId: id, report: { id, result: "refused" } })).toBe(
      "refused",
    );
  });

  test("follows a check request the same way", () => {
    expect(requestState({ pending: true, savedId: null, report: null })).toBe("waiting");
    expect(requestState({ pending: false, savedId: id, report: { id, result: "checked" } })).toBe(
      "checked",
    );
    expect(requestState({ pending: false, savedId: id, report: { id, result: "failed" } })).toBe(
      "failed",
    );
  });
});

describe("checkNotice", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");

  test("says nothing while checks are recent", () => {
    expect(checkNotice("2026-12-08T03:00:00Z", now)).toBeNull();
  });

  test("says when the server last reached GitHub, or that it never has", () => {
    expect(checkNotice("2026-12-06T03:00:00Z", now)).toBe(
      "The server hasn't been able to check for new releases since 6 December 2026. Check that it can reach github.com.",
    );
    expect(checkNotice(null, now)).toBe(
      "The server hasn't been able to check for new releases yet. Check that it can reach github.com.",
    );
  });
});

test("progressNote asks to keep the page open only while the update runs", () => {
  expect(progressNote("waiting")).toBe("Please keep this page open.");
  expect(progressNote("updating")).toBe("Please keep this page open.");
  expect(progressNote("done")).toBeNull();
  expect(progressNote("failed")).toBeNull();
  expect(progressNote("refused")).toBeNull();
});
