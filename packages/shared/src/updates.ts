export const UPDATE_MODES = ["managed", "manual", "hosted"] as const;
export type UpdateMode = (typeof UPDATE_MODES)[number];

export const UPDATE_STATES = ["idle", "updating", "restoring"] as const;
export type UpdateState = (typeof UPDATE_STATES)[number];

export const UPDATE_STEPS = [
  "downloading",
  "backing_up",
  "switching",
  "starting",
  "restoring",
] as const;
export type UpdateStep = (typeof UPDATE_STEPS)[number];

export const UPDATE_RESULTS = [
  "ok",
  "rolled_back",
  "restore_failed",
  "image_unavailable",
  "no_space",
  "backup_failed",
  "restored",
  "interrupted",
] as const;
export type UpdateResult = (typeof UPDATE_RESULTS)[number];

export const UPDATE_UNSUPPORTED_REASONS = ["not_a_release", "not_official", "no_systemd"] as const;
export type UpdateUnsupportedReason = (typeof UPDATE_UNSUPPORTED_REASONS)[number];

export const SCHEDULE_REQUEST_RESULTS = ["applied", "refused"] as const;
export type ScheduleRequestResult = (typeof SCHEDULE_REQUEST_RESULTS)[number];

export const UPDATE_REQUEST_RESULTS = ["refused"] as const;
export type UpdateRequestResult = (typeof UPDATE_REQUEST_RESULTS)[number];

export const CHECK_REQUEST_RESULTS = ["checked", "failed"] as const;
export type CheckRequestResult = (typeof CHECK_REQUEST_RESULTS)[number];

export const STABLE_VERSION = /^v\d+\.\d+\.\d+$/;
export const UPDATE_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const UPDATE_HOUR = /^([01]\d|2[0-3]):00$/;
export const UPDATE_TIME_ZONE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;
export const UPDATE_WINDOW_HOURS = { min: 1, max: 12 } as const;

export interface UpdateRelease {
  version: string;
  publishedAt: string | null;
  notesUrl: string;
}

export interface UpdateSchedule {
  enabled: boolean;
  start: string;
  end: string;
  timeZone: string;
  supported: boolean;
  reason: UpdateUnsupportedReason | "unknown" | null;
}

export interface UpdateScheduleRequest {
  id: string;
  result: ScheduleRequestResult;
}

export interface UpdateRequestReport {
  id: string;
  result: UpdateRequestResult;
}

export interface UpdateCheckRequest {
  id: string;
  result: CheckRequestResult;
}

export interface UpdateLast {
  from: string | null;
  to: string | null;
  result: UpdateResult | "unknown";
  at: string;
  reason: string | null;
}

export interface UpdateStatus {
  schema: 1;
  checkedAt: string | null;
  running: string | null;
  latest: UpdateRelease | null;
  nextMajor: UpdateRelease | null;
  state: UpdateState;
  step: UpdateStep | null;
  schedule: UpdateSchedule;
  scheduleRequest: UpdateScheduleRequest | null;
  updateRequest: UpdateRequestReport | null;
  checkRequest: UpdateCheckRequest | null;
  last: UpdateLast | null;
}

export interface UpdatesResponse {
  mode: UpdateMode;
  canManage: boolean;
  running: string;
  status: UpdateStatus | null;
  pending: { update: string | null; schedule: boolean; check: boolean };
}

export type ScheduleChange = Omit<UpdateSchedule, "supported" | "reason">;

function minutes(time: string): number {
  const [hours = 0, mins = 0] = time.split(":").map(Number);
  return hours * 60 + mins;
}

export function windowMinutes(start: string, end: string): number {
  return (minutes(end) - minutes(start) + 1440) % 1440;
}
