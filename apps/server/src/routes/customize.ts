import { vValidator } from "@hono/valibot-validator";
import { PLAN_FEATURE_META } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { brandingState, saveBrandingHidden } from "../customize";
import { currentPlan } from "../entitlements";
import { type AppEnv, requirePermission } from "../middleware";

async function brandingSnapshot() {
  const state = await brandingState();
  const plan = await currentPlan();
  return {
    allowed: state.allowed,
    hidden: state.hidden,
    requested: state.requested,
    planLabel: plan.entitlements.label,
    lockedMessage: state.allowed ? null : PLAN_FEATURE_META.hideBranding.locked,
  };
}

export const customize = new Hono<AppEnv>()
  .get("/site", async (c) => {
    const branding = await brandingState();
    return c.json({ hideBranding: branding.hidden });
  })

  .get("/branding", requirePermission("manage_branding"), async (c) =>
    c.json(await brandingSnapshot()),
  )

  .patch(
    "/branding",
    requirePermission("manage_branding"),
    vValidator("json", v.object({ hidden: v.boolean() })),
    async (c) => {
      const { hidden } = c.req.valid("json");
      if (!(await saveBrandingHidden(hidden))) {
        return c.json(
          { error: PLAN_FEATURE_META.hideBranding.locked, code: "plan_feature" as const },
          403,
        );
      }
      await recordAudit(
        c,
        "branding.updated",
        hidden ? "Hid UserCue branding" : "Showed UserCue branding",
      );
      return c.json(await brandingSnapshot());
    },
  );
