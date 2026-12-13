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
      const years = await recapYears(user.id, now);
      const asked = c.req.valid("query").year;
      if (!asked && years.length === 0 && openRecapYear(now) === null) {
        return c.json(
          { error: "Year in review opens on 1 November. Come back then to see your year." },
          404,
        );
      }
      if (!asked && years.length === 0) {
        return c.json(
          {
            error:
              "There's no recap for you this year. Recaps are for people who shared, voted or commented before 1 November. Take part next year to get one.",
          },
          404,
        );
      }
      const year = asked ? Number(asked) : years[0];
      if (year === undefined || !years.includes(year))
        return c.json({ error: "No recap for that year." }, 404);
      const viewer = { id: user.id, staff: !user.suspended && user.staff };
      return c.json({ years, ...(await buildRecap(viewer, year)) });
    },
  );
