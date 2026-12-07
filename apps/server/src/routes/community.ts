import { vValidator } from "@hono/valibot-validator";
import { AUTO_ARCHIVE_MAX_DAYS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { autoArchiveDays, setAutoArchiveDays } from "../archive";
import { recordAudit } from "../audit";
import { type AppEnv, requirePermission } from "../middleware";

async function snapshot() {
  return {
    autoArchiveDays: await autoArchiveDays(),
  };
}

export const community = new Hono<AppEnv>()
  .get("/settings", requirePermission("manage_settings"), async (c) => c.json(await snapshot()))

  .patch(
    "/settings",
    requirePermission("manage_settings"),
    vValidator(
      "json",
      v.object({
        autoArchiveDays: v.optional(
          v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(AUTO_ARCHIVE_MAX_DAYS)),
        ),
      }),
    ),
    async (c) => {
      const body = c.req.valid("json");
      if (body.autoArchiveDays !== undefined) await setAutoArchiveDays(body.autoArchiveDays);
      const changed = Object.keys(body);
      if (changed.length) {
        await recordAudit(c, "settings.updated", `Changed settings: ${changed.join(", ")}`);
      }
      return c.json(await snapshot());
    },
  );
