import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { type AppEnv, rateLimit } from "../middleware";
import { onlineAmong } from "../presence";

const MAX_IDS = 100;

export const presence = new Hono<AppEnv>().get(
  "/",
  rateLimit(120, 60),
  vValidator(
    "query",
    v.object({
      ids: v.pipe(
        v.string(),
        v.regex(/^\d{1,10}(,\d{1,10})*$/),
        v.transform((value) => value.split(",").map(Number)),
        v.maxLength(MAX_IDS),
        v.everyItem((id) => id > 0 && id <= 2_147_483_647),
      ),
    }),
  ),
  async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ online: await onlineAmong(c.req.valid("query").ids) });
  },
);
