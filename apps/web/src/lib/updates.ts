import type {
  UpdateLast,
  UpdateSchedule,
  UpdateStatus,
  UpdateUnsupportedReason,
} from "@usercue/shared";

export type ProgressPhase = "waiting" | "updating" | "done" | "failed" | "slow";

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
  if (!input.reachable || (input.status && input.status.state !== "idle")) return "updating";
  return "waiting";
}
