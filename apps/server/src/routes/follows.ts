import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { followPost, isFollowing } from "../followers";
import { redirectTarget } from "../merge";
import { type AppEnv, rateLimit, requireUser } from "../middleware";

const idParam = v.object({
  id: v.pipe(
    v.string(),
    v.transform(Number),
    v.integer(),
    v.minValue(1),
    v.maxValue(Number.MAX_SAFE_INTEGER),
  ),
});

const state = (following: boolean) => ({ following, signedIn: true });

async function resolve(id: number) {
  return (await redirectTarget(id)) ?? id;
}

export const follows = new Hono<AppEnv>()
  .get("/:id/follow", rateLimit(120, 60), vValidator("param", idParam), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ following: false, signedIn: false });
    const id = await resolve(c.req.valid("param").id);
    return c.json(state(await isFollowing(id, user.id)));
  })

  .post("/:id/follow", requireUser, rateLimit(60, 60), vValidator("param", idParam), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    const id = await resolve(c.req.valid("param").id);
    if (!(await followPost(id, user.id, true))) return c.json({ error: "Not found" }, 404);
    return c.json(state(true));
  })

  .delete(
    "/:id/follow",
    requireUser,
    rateLimit(60, 60),
    vValidator("param", idParam),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const id = await resolve(c.req.valid("param").id);
      if (!(await followPost(id, user.id, false))) return c.json({ error: "Not found" }, 404);
      return c.json(state(false));
    },
  );
