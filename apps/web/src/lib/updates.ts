import type {
  UpdateLast,
  UpdateSchedule,
  UpdateStatus,
  UpdateUnsupportedReason,
} from "@usercue/shared";

export type ProgressPhase = "waiting" | "downloading" | "updating" | "done" | "failed" | "slow";

export type ProgressStep = { label: string; state: "done" | "current" | "upcoming" };

const SLOW_AFTER_MS = 15 * 60_000;

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });

export function formatWindow(schedule: Pick<UpdateSchedule, "start" | "end" | "timeZone">): string {
  return `${schedule.start}–${schedule.end} ${schedule.timeZone}`;
}

export function hourOptions(): string[] {
  return Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
}

export function timeZoneOptions(saved: string): string[] {
  const zones = new Set(["UTC", ...Intl.supportedValuesOf("timeZone")]);
  zones.add(saved);
  return [...zones];
}

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function resultText(last: UpdateLast): string {
  const from = last.from ?? "the previous version";
  const to = last.to ?? "the new version";
  const when = day.format(new Date(last.at));
  switch (last.result) {
    case "ok":
      return `Updated to ${to} on ${when}.`;
    case "rolled_back":
      return `The update to ${to} didn't start, so ${from} was restored from the backup taken before it.`;
    case "restore_failed":
      return `The update to ${to} didn't start, and the backup didn't start either. Check logs/update.log in the UserCue folder on the server.`;
    case "image_unavailable":
      return `${to} couldn't be downloaded, so nothing changed. The server tries again next time.`;
    case "no_space":
      return `There wasn't enough disk space for a backup, so ${to} wasn't installed.`;
    case "backup_failed":
      return `The backup before updating to ${to} failed, so nothing changed.`;
    case "restored":
      return `${to} was restored from a backup on ${when}.`;
  }
}

export function unsupportedText(reason: UpdateUnsupportedReason): string {
  switch (reason) {
    case "no_systemd":
      return "This server doesn't use systemd, so updates can't be scheduled.";
    case "not_a_release":
      return "This server runs a branch or a custom image, so it isn't updated automatically.";
    case "not_official":
      return "This server installs UserCue from a fork or a mirror, so it isn't updated automatically.";
  }
}

export function progressPhase(input: {
  reachable: boolean;
  running: string | null;
  status: UpdateStatus | null;
  target: string;
  startedAt: number;
  now: number;
}): ProgressPhase {
  if (input.reachable && input.running === input.target) return "done";
  const last = input.status?.last;
  if (
    input.reachable &&
    last &&
    last.to === input.target &&
    last.result !== "ok" &&
    Date.parse(last.at) >= input.startedAt - 1000
  ) {
    return "failed";
  }
  if (input.now - input.startedAt > SLOW_AFTER_MS) return "slow";
  if (
    input.reachable &&
    input.status?.state === "updating" &&
    input.status.step === "downloading"
  ) {
    return "downloading";
  }
  if (!input.reachable || (input.status && input.status.state !== "idle")) return "updating";
  return "waiting";
}

function eased(start: number, span: number, tau: number, elapsed: number): number {
  return start + span * (1 - Math.exp(-Math.max(0, elapsed) / tau));
}

export function progressPercent(phase: ProgressPhase, sincePhase: number): number | null {
  switch (phase) {
    case "waiting":
      return 5;
    case "downloading":
      return eased(10, 20, 30_000, sincePhase);
    case "updating":
      return eased(30, 60, 60_000, sincePhase);
    case "slow":
      return 90;
    case "done":
      return 100;
    case "failed":
      return null;
  }
}

const STEP_LABELS = ["Download", "Back up and install", "Start"];

const REACHED: Record<ProgressPhase, number> = {
  waiting: -1,
  downloading: 0,
  updating: 1,
  slow: 1,
  done: 3,
  failed: -1,
};

export function progressSteps(phase: ProgressPhase): ProgressStep[] {
  const current = REACHED[phase];
  return STEP_LABELS.map((label, index) => ({
    label,
    state: index < current ? "done" : index === current ? "current" : "upcoming",
  }));
}
