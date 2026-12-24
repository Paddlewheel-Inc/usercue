import { MAINTENANCE_LIMITS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { maintenanceState, saveMaintenance } from "../maintenance";
import { type AppEnv, requirePermission } from "../middleware";
import { optionalStepUpError } from "../two-factor";
import { vValidator } from "../validator";

const canManage = requirePermission("manage_maintenance");

export const maintenance = new Hono<AppEnv>()
  .get("/", canManage, async (c) => c.json(await maintenanceState()))

  .put(
    "/",
    canManage,
    vValidator(
      "json",
      v.object({
        enabled: v.boolean(),
        reason: v.pipe(v.string(), v.trim(), v.maxLength(MAINTENANCE_LIMITS.reason)),
      }),
    ),
    async (c) => {
      const { enabled, reason } = c.req.valid("json");
      const before = await maintenanceState();
      if (enabled !== before.enabled) {
        const stale = await optionalStepUpError(c, "maintenance");
        if (stale) return stale;
      }
      await saveMaintenance(enabled, reason, c.get("user")?.id ?? null);
      if (enabled && !before.enabled) {
        await recordAudit(
          c,
          "settings.maintenance_on",
          reason ? `Turned on maintenance mode: ${reason}` : "Turned on maintenance mode",
        );
      } else if (!enabled && before.enabled) {
        await recordAudit(c, "settings.maintenance_off", "Turned off maintenance mode");
      } else if (enabled && reason !== before.reason) {
        await recordAudit(c, "settings.maintenance_reason", "Changed the maintenance message");
      }
      return c.json(await maintenanceState());
    },
  );
