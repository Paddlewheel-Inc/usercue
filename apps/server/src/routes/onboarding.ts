import { Hono } from "hono";
import { type AppEnv, requirePermission } from "../middleware";
import { finishOnboarding } from "../onboarding";

export const onboarding = new Hono<AppEnv>().post(
  "/done",
  requirePermission("manage_settings"),
  async (c) => {
    await finishOnboarding();
    return c.json({ ok: true });
  },
);
