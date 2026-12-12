import { randomUUID } from "node:crypto";
import { existsSync, linkSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CHECK_REQUEST_RESULTS,
  SCHEDULE_REQUEST_RESULTS,
  type ScheduleChange,
  STABLE_VERSION,
  UPDATE_REQUEST_RESULTS,
  UPDATE_RESULTS,
  UPDATE_STATES,
  UPDATE_STEPS,
  UPDATE_TIME,
  UPDATE_TIME_ZONE,
  UPDATE_UNSUPPORTED_REASONS,
  type UpdateMode,
  type UpdateStatus,
  type UpdatesResponse,
} from "@usercue/shared";
import * as v from "valibot";
import { version } from "../../../package.json";
import { planFilePath } from "./entitlements";
import { env } from "./env";

const stableVersion = v.pipe(v.string(), v.regex(STABLE_VERSION));
const timestamp = v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/));
const notesUrl = v.pipe(
  v.string(),
  v.regex(/^https:\/\/github\.com\/Paddlewheel-Inc\/usercue\/releases\/tag\/v\d+\.\d+\.\d+$/),
);
const release = v.nullable(
  v.object({ version: stableVersion, publishedAt: v.nullable(timestamp), notesUrl }),
);

const requestId = v.pipe(v.string(), v.regex(/^[A-Za-z0-9-]{8,64}$/));

const StatusSchema = v.object({
  schema: v.literal(1),
  checkedAt: v.nullable(timestamp),
  running: v.nullable(stableVersion),
  latest: release,
  nextMajor: release,
  state: v.fallback(v.picklist(UPDATE_STATES), "updating"),
  step: v.fallback(v.nullable(v.picklist(UPDATE_STEPS)), null),
  schedule: v.object({
    enabled: v.boolean(),
    start: v.pipe(v.string(), v.regex(UPDATE_TIME)),
    end: v.pipe(v.string(), v.regex(UPDATE_TIME)),
    timeZone: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
    supported: v.boolean(),
    reason: v.fallback(
      v.nullable(v.picklist([...UPDATE_UNSUPPORTED_REASONS, "unknown"])),
      "unknown",
    ),
  }),
  scheduleRequest: v.optional(
    v.fallback(
      v.nullable(
        v.object({
          id: requestId,
          result: v.picklist(SCHEDULE_REQUEST_RESULTS),
        }),
      ),
      null,
    ),
    null,
  ),
  updateRequest: v.optional(
    v.fallback(
      v.nullable(v.object({ id: requestId, result: v.picklist(UPDATE_REQUEST_RESULTS) })),
      null,
    ),
    null,
  ),
  checkRequest: v.optional(
    v.fallback(
      v.nullable(v.object({ id: requestId, result: v.picklist(CHECK_REQUEST_RESULTS) })),
      null,
    ),
    null,
  ),
  last: v.nullable(
    v.object({
      from: v.nullable(stableVersion),
      to: v.nullable(stableVersion),
      result: v.fallback(v.picklist([...UPDATE_RESULTS, "unknown"]), "unknown"),
      at: timestamp,
      reason: v.nullable(v.pipe(v.string(), v.regex(/^[a-z_]+$/))),
    }),
  ),
});

export function parseUpdateStatus(raw: string): UpdateStatus | null {
  try {
    const parsed = v.safeParse(StatusSchema, JSON.parse(raw));
    return parsed.success ? parsed.output : null;
  } catch {
    return null;
  }
}

export function readUpdateStatus(): UpdateStatus | null {
  if (!env.controlDir) return null;
  try {
    return parseUpdateStatus(readFileSync(join(env.controlDir, "status", "status.json"), "utf8"));
  } catch {
    return null;
  }
}

export function updateMode(): UpdateMode {
  if (planFilePath()) return "hosted";
  return readUpdateStatus() ? "managed" : "manual";
}

export function runningVersion(): string {
  return `v${version}`;
}

export function pendingRequests(): UpdatesResponse["pending"] {
  if (!env.controlDir) return { update: null, schedule: false, check: false };
  const requests = join(env.controlDir, "requests");
  let update: string | null = null;
  try {
    const match = /^version=(v\d+\.\d+\.\d+)$/m.exec(
      readFileSync(join(requests, "update"), "utf8"),
    );
    update = match?.[1] ?? null;
  } catch {
    update = null;
  }
  return {
    update,
    schedule: existsSync(join(requests, "schedule")),
    check: existsSync(join(requests, "check")),
  };
}

function temporaryRequest(content: string): string {
  const temporary = join(env.controlDir, "requests", `.${randomUUID()}.tmp`);
  writeFileSync(temporary, content, { mode: 0o600 });
  return temporary;
}

function placeRequest(name: string, content: string): boolean {
  const temporary = temporaryRequest(content);
  try {
    linkSync(temporary, join(env.controlDir, "requests", name));
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "EEXIST") return false;
    throw error;
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function writeUpdateRequest(target: string): string | null {
  const id = randomUUID();
  return placeRequest("update", `id=${id}\nversion=${target}\n`) ? id : null;
}

export function writeCheckRequest(): string | null {
  const id = randomUUID();
  return placeRequest("check", `id=${id}\n`) ? id : null;
}

export function writeScheduleRequest(schedule: ScheduleChange): string {
  const id = randomUUID();
  const temporary = temporaryRequest(
    `id=${id}\nenabled=${schedule.enabled}\nstart=${schedule.start}\nend=${schedule.end}\ntimezone=${schedule.timeZone}\n`,
  );
  renameSync(temporary, join(env.controlDir, "requests", "schedule"));
  return id;
}

export function isTimeZone(zone: string): boolean {
  if (!UPDATE_TIME_ZONE.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
