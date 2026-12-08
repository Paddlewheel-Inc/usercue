import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { type MonitorState, STATUS_PAGE_LIMITS } from "@usercue/shared";
import { db } from "./db";
import { env } from "./env";
import { fetchIntegration } from "./transport";

const CHECK_TIMEOUT_MS = 10_000;
export const CHECK_EVERY_MS = 5 * 60 * 1000;

interface MonitorRow {
  id: number;
  name: string;
  url: string;
  position: number;
  state: MonitorState;
  status_code: number | null;
  latency_ms: number | null;
  error: string;
  checked_at: number | null;
  changed_at: number | null;
}

interface DayRow {
  monitor_id: number;
  day: string;
  checks: number;
  up: number;
}

const PRIVATE = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  PRIVATE.addSubnet(address, prefix, "ipv4");
}
for (const [address, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  PRIVATE.addSubnet(address, prefix, "ipv6");
}

export function privateAddress(address: string): boolean {
  const plain = address.toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(plain)?.[1];
  const ip = mapped ?? plain;
  const family = isIP(ip);
  if (!family) return true;
  return PRIVATE.check(ip, family === 4 ? "ipv4" : "ipv6");
}

export function parseMonitorUrl(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    const web = url.protocol === "https:" || url.protocol === "http:";
    if (!web || url.username || url.password) return null;
    return value.trim().length <= STATUS_PAGE_LIMITS.url ? url : null;
  } catch {
    return null;
  }
}

export async function addressProblem(url: URL): Promise<string | null> {
  if (env.statusMonitorPrivate) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost"))
    return "Private addresses can't be monitored.";
  let addresses: string[];
  if (isIP(host)) addresses = [host];
  else {
    try {
      addresses = (await lookup(host, { all: true })).map((entry) => entry.address);
    } catch {
      return null;
    }
  }
  return addresses.some(privateAddress) ? "Private addresses can't be monitored." : null;
}

const listRows = db.query<MonitorRow>(
  `SELECT id, name, url, position, state, status_code, latency_ms, error, checked_at, changed_at
   FROM status_monitors ORDER BY position, id`,
);
const findRow = db.query<MonitorRow>(
  `SELECT id, name, url, position, state, status_code, latency_ms, error, checked_at, changed_at
   FROM status_monitors WHERE id = ?`,
);
const countRows = db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM status_monitors");
const insertRow = db.query<{ id: number }>(
  `INSERT INTO status_monitors (name, url, position)
   VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM status_monitors)) RETURNING id`,
);
const updateRow = db.query<{ id: number }>(
  `UPDATE status_monitors
   SET name = ?, url = ?,
       state = CASE WHEN url = ? THEN state ELSE 'unknown' END,
       checked_at = CASE WHEN url = ? THEN checked_at ELSE NULL END
   WHERE id = ? RETURNING id`,
);
const deleteRow = db.query<{ id: number }>("DELETE FROM status_monitors WHERE id = ? RETURNING id");
const setPosition = db.query("UPDATE status_monitors SET position = ? WHERE id = ?");
const recordRow = db.query(
  `UPDATE status_monitors
   SET state = ?, status_code = ?, latency_ms = ?, error = ?,
       checked_at = EXTRACT(EPOCH FROM NOW())::bigint,
       changed_at = CASE WHEN state = ? THEN changed_at ELSE EXTRACT(EPOCH FROM NOW())::bigint END
   WHERE id = ? AND url = ?`,
);
const recordDay = db.query(
  `INSERT INTO status_monitor_days (monitor_id, day, checks, up)
   SELECT id, (NOW() AT TIME ZONE 'UTC')::date, 1, ? FROM status_monitors WHERE id = ? AND url = ?
   ON CONFLICT (monitor_id, day)
   DO UPDATE SET checks = status_monitor_days.checks + 1, up = status_monitor_days.up + EXCLUDED.up`,
);
const listDays = db.query<DayRow>(
  `SELECT monitor_id, to_char(day, 'YYYY-MM-DD') AS day, checks, up FROM status_monitor_days
   WHERE day > (NOW() AT TIME ZONE 'UTC')::date - ?::int ORDER BY day`,
);
const pruneDays = db.query(
  "DELETE FROM status_monitor_days WHERE day <= (NOW() AT TIME ZONE 'UTC')::date - ?::int",
);
const dueRows = db.query<MonitorRow>(
  `SELECT id, name, url, position, state, status_code, latency_ms, error, checked_at, changed_at
   FROM status_monitors
   WHERE checked_at IS NULL OR checked_at <= EXTRACT(EPOCH FROM NOW())::bigint - ?
   ORDER BY checked_at NULLS FIRST LIMIT ?`,
);

export async function countMonitors() {
  return (await countRows.get())?.n ?? 0;
}

export async function createMonitor(name: string, url: URL) {
  return (await insertRow.get(name, url.href))?.id ?? null;
}

export async function updateMonitor(id: number, name: string, url: URL) {
  return Boolean(await updateRow.get(name, url.href, url.href, url.href, id));
}

export async function deleteMonitor(id: number) {
  return Boolean(await deleteRow.get(id));
}

export async function reorderMonitors(ids: number[]) {
  await db.transaction(async () => {
    for (const [index, id] of ids.entries()) await setPosition.run(index + 1, id);
  });
}

export async function findMonitor(id: number) {
  return (await findRow.get(id)) ?? null;
}

export interface CheckResult {
  state: "up" | "down";
  statusCode: number | null;
  latencyMs: number | null;
  error: string;
}

export async function probe(target: string): Promise<CheckResult> {
  const url = parseMonitorUrl(target);
  if (!url) return { state: "down", statusCode: null, latencyMs: null, error: "Invalid address" };
  const blocked = await addressProblem(url);
  if (blocked) return { state: "down", statusCode: null, latencyMs: null, error: blocked };
  const began = performance.now();
  try {
    const response = await fetchIntegration(url, {
      method: "GET",
      redirect: "manual",
      headers: { "User-Agent": "UserCue-Status", Accept: "*/*" },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    const latencyMs = Math.round(performance.now() - began);
    await response.body?.cancel().catch(() => {});
    const up = response.status < 400;
    return {
      state: up ? "up" : "down",
      statusCode: response.status,
      latencyMs,
      error: up ? "" : `HTTP ${response.status}`,
    };
  } catch (cause) {
    const timedOut = cause instanceof Error && cause.name === "TimeoutError";
    return {
      state: "down",
      statusCode: null,
      latencyMs: null,
      error: timedOut
        ? `No answer within ${CHECK_TIMEOUT_MS / 1000} seconds`
        : (cause instanceof Error ? cause.message : "Request failed").slice(0, 200),
    };
  }
}

export async function checkMonitor(row: Pick<MonitorRow, "id" | "url" | "state">) {
  const result = await probe(row.url);
  await db.transaction(async () => {
    await recordRow.run(
      result.state,
      result.statusCode,
      result.latencyMs,
      result.error,
      result.state,
      row.id,
      row.url,
    );
    await recordDay.run(result.state === "up" ? 1 : 0, row.id, row.url);
  });
  return result;
}

export async function runMonitors() {
  const due = await dueRows.all(
    Math.floor(CHECK_EVERY_MS / 1000) - 30,
    STATUS_PAGE_LIMITS.monitors,
  );
  await Promise.all(due.map((row) => checkMonitor(row)));
}

export async function pruneMonitorDays() {
  await pruneDays.run(STATUS_PAGE_LIMITS.days);
}

function serialize(row: MonitorRow, days: DayRow[], withUrl: boolean) {
  const own = days.filter((day) => day.monitor_id === row.id);
  const checks = own.reduce((sum, day) => sum + day.checks, 0);
  const up = own.reduce((sum, day) => sum + day.up, 0);
  return {
    id: row.id,
    name: row.name,
    state: row.state,
    latencyMs: row.latency_ms,
    checkedAt: row.checked_at,
    changedAt: row.changed_at,
    uptime: checks ? Math.round((up / checks) * 10000) / 100 : null,
    days: own.map(({ day, checks, up }) => ({ day, checks, up })),
    ...(withUrl ? { url: row.url, statusCode: row.status_code, error: row.error } : {}),
  };
}

export async function listMonitors(withUrl: boolean) {
  const [rows, days] = await Promise.all([listRows.all(), listDays.all(STATUS_PAGE_LIMITS.days)]);
  return rows.map((row) => serialize(row, days, withUrl));
}
