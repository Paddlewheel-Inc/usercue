import { vValidator } from "@hono/valibot-validator";
import { POST_VISIBILITIES } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";
import { knownRoles, postRoles, savePostVisibility } from "../visibility";

const idParam = v.object({
  id: v.pipe(v.string(), v.regex(/^\d{1,10}$/), v.transform(Number), v.integer(), v.minValue(1)),
});
const body = v.object({
  visibility: v.picklist(POST_VISIBILITIES),
  roleIds: v.optional(
    v.pipe(v.array(v.pipe(v.number(), v.integer(), v.minValue(1))), v.maxLength(50)),
    [],
  ),
});

const findPost = db.query<{ id: number; title: string }>(
  "SELECT id, title FROM posts WHERE id = ? FOR UPDATE",
);
const readVisibility = db.query<{ visibility: string }>(
  "SELECT visibility FROM posts WHERE id = ?",
);

const LABELS = { public: "public", staff: "staff only", roles: "limited to chosen roles" };

export const postVisibility = new Hono<AppEnv>()
  .get(
    "/:id/visibility",
    requirePermission("manage_posts"),
    vValidator("param", idParam),
    async (c) => {
      const { id } = c.req.valid("param");
      const row = await readVisibility.get(id);
      if (!row) return c.json({ error: "Not found" }, 404);
      return c.json({ visibility: row.visibility, roles: await postRoles(id) });
    },
  )

  .put(
    "/:id/visibility",
    requirePermission("manage_posts"),
    vValidator("param", idParam),
    vValidator("json", body),
    async (c) => {
      const { id } = c.req.valid("param");
      const { visibility, roleIds } = c.req.valid("json");
      const ids = [...new Set(roleIds)];
      if (visibility === "roles" && !ids.length) {
        return c.json({ error: "Choose at least one role." }, 400);
      }
      if (visibility === "roles" && !(await knownRoles(ids))) {
        return c.json({ error: "Unknown role." }, 400);
      }
      const post = await db.transaction(async () => {
        const row = await findPost.get(id);
        if (!row) return undefined;
        await savePostVisibility(id, visibility, ids);
        return row;
      });
      if (!post) return c.json({ error: "Not found" }, 404);
      await recordAudit(c, "post.visibility", `Made “${post.title}” ${LABELS[visibility]}`);
      return c.json({ visibility, roles: await postRoles(id) });
    },
  );
