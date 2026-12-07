import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { archivePost, unarchivePost } from "../archive";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";

const idParam = v.object({
  id: v.pipe(
    v.string(),
    v.transform(Number),
    v.integer(),
    v.minValue(1),
    v.maxValue(2_147_483_647),
  ),
});

const findTitle = db.query<{ title: string }>("SELECT title FROM posts WHERE id = ?");

export const postArchive = new Hono<AppEnv>().post(
  "/:id/archive",
  requirePermission("manage_posts"),
  vValidator("param", idParam),
  vValidator("json", v.object({ archived: v.boolean() })),
  async (c) => {
    const { id } = c.req.valid("param");
    const { archived } = c.req.valid("json");
    const post = await findTitle.get(id);
    if (!post) return c.json({ error: "Not found" }, 404);
    if (archived) await archivePost(id);
    else await unarchivePost(id);
    await recordAudit(
      c,
      archived ? "post.archived" : "post.unarchived",
      `${archived ? "Archived" : "Unarchived"} “${post.title}”`,
    );
    return c.json({ ok: true, archived });
  },
);
