import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { type AppEnv, rateLimit, requireUser } from "../middleware";
import { loadProfile, profileVisible, setProfileVisible } from "../profiles";
import { viewerOf } from "../visibility";

const idParam = v.object({
  id: v.pipe(
    v.string(),
    v.regex(/^\d{1,10}$/),
    v.transform(Number),
    v.integer(),
    v.minValue(1),
    v.maxValue(2_147_483_647),
  ),
});

export const profiles = new Hono<AppEnv>()
  .get("/me", requireUser, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    return c.json({ id: user.id, visible: await profileVisible(user.id) });
  })

  .patch(
    "/me",
    requireUser,
    rateLimit(20, 60),
    vValidator("json", v.object({ visible: v.boolean() })),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const { visible } = c.req.valid("json");
      await setProfileVisible(user.id, visible);
      return c.json({ id: user.id, visible });
    },
  )

  .get("/:id", rateLimit(120, 60), vValidator("param", idParam), async (c) => {
    const profile = await loadProfile(c.req.valid("param").id, viewerOf(c));
    if (!profile) return c.json({ error: "Not found" }, 404);
    return c.json(profile);
  });
