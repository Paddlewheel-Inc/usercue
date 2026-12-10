import { LIMITS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";
import { ogPost } from "../og";
import { vValidator } from "../validator";

const idParam = v.object({
  id: v.pipe(
    v.string(),
    v.transform(Number),
    v.integer(),
    v.minValue(1),
    v.maxValue(2_147_483_647),
  ),
});

const preview = v.object({
  title: v.pipe(v.string(), v.trim(), v.maxLength(LIMITS.title)),
  image: v.union([
    v.literal(""),
    v.pipe(v.string(), v.regex(/^\/api\/uploads\/[A-Za-z0-9_-]+\.(png|jpg|gif)$/)),
  ]),
});

const find = db.query<{ title: string; og_title: string; og_image: string }>(
  "SELECT title, og_title, og_image FROM posts WHERE id = ?",
);
const save = db.query("UPDATE posts SET og_title = ?, og_image = ? WHERE id = ?");

export const postLinkPreview = new Hono<AppEnv>()
  .get(
    "/:id/link-preview",
    requirePermission("manage_posts"),
    vValidator("param", idParam),
    async (c) => {
      const { id } = c.req.valid("param");
      const post = await find.get(id);
      if (!post) return c.json({ error: "Not found" }, 404);
      return c.json({
        title: post.og_title,
        image: post.og_image,
        postTitle: post.title,
        public: Boolean(await ogPost.get(id)),
      });
    },
  )
  .put(
    "/:id/link-preview",
    requirePermission("manage_posts"),
    vValidator("param", idParam),
    vValidator("json", preview),
    async (c) => {
      const { id } = c.req.valid("param");
      const { title, image } = c.req.valid("json");
      const post = await find.get(id);
      if (!post) return c.json({ error: "Not found" }, 404);
      await save.run(title.replaceAll("\0", ""), image, id);
      await recordAudit(c, "post.edited", `Changed the link preview of “${post.title}”`);
      return c.json({ ok: true });
    },
  );
