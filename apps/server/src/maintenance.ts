import { MAINTENANCE_DEFAULT_REASON } from "@usercue/shared";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { db } from "./db";
import { forgetPublishedUpdates } from "./embed";
import { type AppEnv, apiKeyUser, type SessionUser } from "./middleware";
import { hasPermission } from "./roles";

interface MaintenanceRow {
  maintenance_mode: number;
  maintenance_reason: string;
  maintenance_since: number | string | null;
  maintenance_by: number | null;
  by_name: string | null;
}

export interface MaintenanceState {
  enabled: boolean;
  reason: string;
  since: number | null;
  by: { id: number; name: string } | null;
}

const select = db.query<MaintenanceRow>(
  `SELECT w.maintenance_mode, w.maintenance_reason, w.maintenance_since, w.maintenance_by,
          u.name AS by_name
   FROM workspace w
   LEFT JOIN users u ON u.id = w.maintenance_by
   WHERE w.id = 1`,
);
const update = db.query(
  `UPDATE workspace
   SET maintenance_mode = $mode,
       maintenance_reason = $reason,
       maintenance_since = CASE
         WHEN $mode = 0 THEN NULL
         WHEN maintenance_mode = 1 THEN maintenance_since
         ELSE $now::bigint
       END,
       maintenance_by = CASE
         WHEN $mode = 0 THEN NULL
         WHEN maintenance_mode = 1 THEN maintenance_by
         ELSE $by::int
       END
   WHERE id = 1`,
);

export async function maintenanceState(): Promise<MaintenanceState> {
  const row = await select.get();
  if (!row) return { enabled: false, reason: "", since: null, by: null };
  return {
    enabled: row.maintenance_mode === 1,
    reason: row.maintenance_reason,
    since: row.maintenance_since === null ? null : Number(row.maintenance_since),
    by:
      row.maintenance_by !== null && row.by_name !== null
        ? { id: row.maintenance_by, name: row.by_name }
        : null,
  };
}

export async function saveMaintenance(enabled: boolean, reason: string, by: number | null) {
  await update.run({
    mode: enabled ? 1 : 0,
    reason,
    now: Math.floor(Date.now() / 1000),
    by,
  });
  forgetPublishedUpdates();
}

export function maintenanceMessage(state: { reason: string }): string {
  return state.reason.trim() || MAINTENANCE_DEFAULT_REASON;
}

export function bypassesMaintenance(user: SessionUser | null | undefined): boolean {
  return Boolean(user && !user.suspended && hasPermission(user.permissions, "manage_maintenance"));
}

const OPEN_PATHS = [/^\/api\/auth(?:\/|$)/, /^\/api\/captcha(?:\/|$)/, /^\/api\/v1\/me$/];
const OPEN_READS = [/^\/api\/customize\//];

export function openDuringMaintenance(method: string, path: string): boolean {
  if (OPEN_PATHS.some((pattern) => pattern.test(path))) return true;
  const read = method === "GET" || method === "HEAD";
  return read && OPEN_READS.some((pattern) => pattern.test(path));
}

async function refuse(c: Context<AppEnv>) {
  const state = await maintenanceState();
  if (!state.enabled) return null;
  return c.json({ error: maintenanceMessage(state), maintenance: true }, 503, {
    "Cache-Control": "no-store",
    "Retry-After": "300",
  });
}

export const maintenanceGate = createMiddleware<AppEnv>(async (c, next) => {
  if (openDuringMaintenance(c.req.method, c.req.path)) return next();
  if (bypassesMaintenance(c.get("user"))) return next();
  const refused = await refuse(c);
  if (!refused) return next();
  if (c.get("apiKeyId") === null && bypassesMaintenance(await apiKeyUser(c))) return next();
  return refused;
});

export const maintenanceGateForCookies = createMiddleware<AppEnv>(async (c, next) => {
  if (c.req.path.startsWith("/api/v1/")) return next();
  return maintenanceGate(c, next);
});
