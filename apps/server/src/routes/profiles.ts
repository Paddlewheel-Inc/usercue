import { Hono } from "hono";
import * as v from "valibot";
import { type AppEnv, rateLimit, requireUser } from "../middleware";
import { onlineAmong, onlineIndicatorsEnabled, setShowsOnline, showsOnline } from "../presence";
import { loadProfile, profileBio, profileVisible, setProfileVisible } from "../profiles";
import { vValidator } from "../validator";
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
    return c.json({
      id: user.id,
      visible: await profileVisible(user.id),
      bio: await profileBio(user.id),
      showOnline: await showsOnline(user.id),
      onlineIndicators: await onlineIndicatorsEnabled(),
    });
  })

  .patch(
    "/me",
    requireUser,
    rateLimit(20, 60),
    vValidator(
      "json",
      v.object({ visible: v.optional(v.boolean()), showOnline: v.optional(v.boolean()) }),
    ),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const body = c.req.valid("json");
      if (body.visible !== undefined) await setProfileVisible(user.id, body.visible);
      if (body.showOnline !== undefined) await setShowsOnline(user.id, body.showOnline);
      return c.json({
        id: user.id,
        visible: await profileVisible(user.id),
        bio: await profileBio(user.id),
        showOnline: await showsOnline(user.id),
        onlineIndicators: await onlineIndicatorsEnabled(),
      });
    },
  )

  .get("/:id", rateLimit(120, 60), vValidator("param", idParam), async (c) => {
    const profile = await loadProfile(c.req.valid("param").id, viewerOf(c));
    if (!profile) return c.json({ error: "Not found" }, 404);
    const online = !profile.hidden && (await onlineAmong([profile.id])).length > 0;
    return c.json({ ...profile, online });
  });
