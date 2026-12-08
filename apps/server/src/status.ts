import { Hono } from "hono";
import { version } from "../../../package.json";
import { db } from "./db";
import { jobsHeartbeat } from "./jobs";

const startedAt = Date.now();
const CACHE_MS = 5_000;
const DATABASE_TIMEOUT_MS = 2_000;

export type ServiceState = "operational" | "degraded" | "down";

interface Check {
  status: "ok" | "failing" | "stale" | "off";
  latencyMs?: number;
  lastRunAt?: string | null;
}

export interface StatusReport {
  status: ServiceState;
  version: string;
  startedAt: string;
  uptime: number;
  checkedAt: string;
  checks: { database: Check; jobs: Check };
}

async function checkDatabase(): Promise<Check> {
  const began = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      db.query("SELECT 1 AS ok").get(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), DATABASE_TIMEOUT_MS);
      }),
    ]);
    return { status: "ok", latencyMs: Math.round(performance.now() - began) };
  } catch {
    return { status: "failing" };
  } finally {
    clearTimeout(timer);
  }
}

export function checkJobs(now = Date.now(), beat = jobsHeartbeat()): Check {
  if (!beat.started) return { status: "off", lastRunAt: null };
  const lastRunAt = beat.lastTick ? new Date(beat.lastTick).toISOString() : null;
  const since = now - (beat.lastTick || beat.started);
  return { status: since > beat.intervalMs * 3 ? "stale" : "ok", lastRunAt };
}

export function overall(checks: StatusReport["checks"]): ServiceState {
  if (checks.database.status !== "ok") return "down";
  if (checks.jobs.status === "stale") return "degraded";
  return "operational";
}

let cached: { at: number; report: Promise<StatusReport> } | null = null;

async function build(): Promise<StatusReport> {
  const now = Date.now();
  const checks = { database: await checkDatabase(), jobs: checkJobs(now) };
  return {
    status: overall(checks),
    version,
    startedAt: new Date(startedAt).toISOString(),
    uptime: Math.floor((now - startedAt) / 1000),
    checkedAt: new Date(now).toISOString(),
    checks,
  };
}

export function statusReport(): Promise<StatusReport> {
  if (!cached || Date.now() - cached.at >= CACHE_MS) {
    cached = { at: Date.now(), report: build() };
  }
  return cached.report;
}

export function resetStatusCache() {
  cached = null;
}

export const statusRoutes = new Hono().get("/status", async (c) => {
  const report = await statusReport();
  return c.json(report, report.status === "down" ? 503 : 200, {
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
  });
});
