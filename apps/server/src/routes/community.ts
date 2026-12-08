import { vValidator } from "@hono/valibot-validator";
import { AUTO_ARCHIVE_MAX_DAYS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { autoArchiveDays, setAutoArchiveDays } from "../archive";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";
import { setVisitorGuide, visitorGuideEnabled } from "../onboarding";
import { onlineIndicatorsEnabled, setOnlineIndicators } from "../presence";
import { recapEnabled, setRecapEnabled } from "../recap";

const readNotify = db.query<{ report_notify: number }>(
  "SELECT report_notify FROM workspace WHERE id = 1",
);
const writeNotify = db.query("UPDATE workspace SET report_notify = ? WHERE id = 1");

async function snapshot() {
  return {
    autoArchiveDays: await autoArchiveDays(),
    reportNotify: (await readNotify.get())?.report_notify === 1,
    recapEnabled: await recapEnabled(),
    visitorGuide: await visitorGuideEnabled(),
    onlineIndicators: await onlineIndicatorsEnabled(),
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
        reportNotify: v.optional(v.boolean()),
        recapEnabled: v.optional(v.boolean()),
        visitorGuide: v.optional(v.boolean()),
        onlineIndicators: v.optional(v.boolean()),
      }),
    ),
    async (c) => {
      const body = c.req.valid("json");
      if (body.autoArchiveDays !== undefined) await setAutoArchiveDays(body.autoArchiveDays);
      if (body.reportNotify !== undefined) await writeNotify.run(body.reportNotify ? 1 : 0);
      if (body.recapEnabled !== undefined) await setRecapEnabled(body.recapEnabled);
      if (body.visitorGuide !== undefined) await setVisitorGuide(body.visitorGuide);
      if (body.onlineIndicators !== undefined) await setOnlineIndicators(body.onlineIndicators);
      const changed = Object.keys(body);
      if (changed.length) {
        await recordAudit(c, "settings.updated", `Changed settings: ${changed.join(", ")}`);
      }
      return c.json(await snapshot());
    },
  );
