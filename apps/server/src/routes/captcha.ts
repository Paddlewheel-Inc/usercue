import { Hono } from "hono";
import { activeProvider, createAltchaChallenge } from "../captcha";
import type { AppEnv } from "../middleware";
import { getWorkspace } from "../workspace";

export const captcha = new Hono<AppEnv>().get("/altcha", async (c) => {
  if (activeProvider(await getWorkspace()) !== "altcha") {
    return c.json({ error: "ALTCHA is not in use." }, 404);
  }
  c.header("Cache-Control", "no-store");
  return c.json(await createAltchaChallenge());
});
