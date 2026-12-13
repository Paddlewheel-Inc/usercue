import { Hono } from "hono";
import * as v from "valibot";
import { type AppEnv, rateLimit, requireUser } from "../middleware";
import { buildRecap, openRecapYear, recapEnabled, recapYears } from "../recap";
import { vValidator } from "../validator";

export const recap = new Hono<AppEnv>()
  .use(requireUser)
  .get(
    "/",
    rateLimit(30, 60),
    vValidator("query", v.object({ year: v.optional(v.pipe(v.string(), v.regex(/^\d{4}$/))) })),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (!(await recapEnabled())) return c.json({ error: "Recaps are turned off." }, 404);
      const now = new Date();
      const open = openRecapYear(now);
      if (open === null) {
        return c.json(
          { error: "Year in review opens on 1 November. Come back then to see your year." },
          404,
        );
      }
      const years = await recapYears(user.id, now);
      const asked = c.req.valid("query").year;
      const year = asked ? Number(asked) : open;
      if (!years.includes(year)) return c.json({ error: "No recap for that year." }, 404);
      const viewer = { id: user.id, staff: !user.suspended && user.staff };
      return c.json({ years, ...(await buildRecap(viewer, year)) });
    },
  );
