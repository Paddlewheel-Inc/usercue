import { Hono } from "hono";
import { healthReport } from "../health";
import { type AppEnv, requirePermission } from "../middleware";

export const health = new Hono<AppEnv>().get(
  "/health",
  requirePermission("manage_settings"),
  async (c) => c.json({ checks: await healthReport() }),
);
