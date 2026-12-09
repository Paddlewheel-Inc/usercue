import { Hono } from "hono";
import { version } from "../../../package.json";

export const versionRoutes = new Hono().get("/version", (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ version, revision: process.env.USERCUE_REVISION ?? "unknown" });
});
