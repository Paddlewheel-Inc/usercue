import {
  CUSTOM_ICON_URL,
  ROADMAP_LIMITS,
  STATUSES,
  WORKFLOW_ICONS,
  type WorkflowStatus,
} from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { iconChoiceError } from "../icons";
import { type AppEnv, requirePermission } from "../middleware";
import { vValidator } from "../validator";
import { viewerOf } from "../visibility";
import {
  findWorkflowStatus,
  roadmapPage,
  saveRoadmapPage,
  WORKFLOW_COLUMNS,
  workflowFor,
} from "../workflow";
import { roadmapEnabled } from "../workspace";

const fields = {
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(40)),
  icon: v.union([v.picklist(WORKFLOW_ICONS), v.pipe(v.string(), v.regex(CUSTOM_ICON_URL))]),
  color: v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/)),
  roadmap: v.optional(v.boolean()),
  description: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(ROADMAP_LIMITS.description))),
};
const statusParam = v.object({ id: v.pipe(v.string(), v.maxLength(80)) });
const RETURNING = `RETURNING ${WORKFLOW_COLUMNS}`;
const update = db.query<WorkflowStatus>(
  `UPDATE workflow_statuses SET name = ?, icon = ?, color = ?, private = COALESCE(?::int, private),
     roadmap = COALESCE(?::int, roadmap), description = COALESCE(?, description)
   WHERE id = ? ${RETURNING}`,
);
const insert = db.query<WorkflowStatus>(
  `INSERT INTO workflow_statuses
     (id, name, icon, color, category, position, private, roadmap, description)
   VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM workflow_statuses), ?, ?, ?)
   ${RETURNING}`,
);
const flag = (value: boolean | undefined) => (value === undefined ? null : value ? 1 : 0);
const publicUse = db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM posts WHERE status = ?");
const privateUse = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM posts WHERE private_status = ?",
);
const publicLeft = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM workflow_statuses WHERE private = 0 AND id <> ?",
);

const plural = (n: number) => (n === 1 ? "1 post uses" : `${n} posts use`);
const them = (n: number) => (n === 1 ? "it" : "them");

export const workflow = new Hono<AppEnv>()
  .get("/", async (c) => c.json(await workflowFor(viewerOf(c).staff)))
  .get("/roadmap", async (c) => {
    if (!viewerOf(c).staff && !(await roadmapEnabled())) {
      return c.json({ error: "The roadmap isn't available." }, 404);
    }
    return c.json(await roadmapPage());
  })
  .put(
    "/roadmap",
    requirePermission("manage_settings"),
    vValidator(
      "json",
      v.object({
        title: v.pipe(v.string(), v.trim(), v.maxLength(ROADMAP_LIMITS.title)),
        intro: v.pipe(v.string(), v.trim(), v.maxLength(ROADMAP_LIMITS.intro)),
      }),
    ),
    async (c) => {
      const { title, intro } = c.req.valid("json");
      const page = await saveRoadmapPage(title, intro);
      await recordAudit(c, "settings.updated", "Changed the roadmap page");
      return c.json(page);
    },
  )
  .post(
    "/",
    requirePermission("manage_settings"),
    vValidator(
      "json",
      v.object({ ...fields, category: v.picklist(STATUSES), private: v.optional(v.boolean()) }),
    ),
    async (c) => {
      const { name, icon, color, category, roadmap, description } = c.req.valid("json");
      const problem = await iconChoiceError(icon, false);
      if (problem) return c.json({ error: problem }, 400);
      const status = await insert.get(
        `custom_${crypto.randomUUID()}`,
        name,
        icon,
        color.toLowerCase(),
        category,
        c.req.valid("json").private ? 1 : 0,
        flag(roadmap),
        description ?? "",
      );
      if (!status) return c.json({ error: "Could not create status" }, 500);
      return c.json(status, 201);
    },
  )
  .patch(
    "/:id",
    requirePermission("manage_settings"),
    vValidator("param", statusParam),
    vValidator("json", v.object({ ...fields, private: v.optional(v.boolean()) })),
    async (c) => {
      const { name, icon, color, roadmap, description } = c.req.valid("json");
      const wanted = c.req.valid("json").private;
      const { id } = c.req.valid("param");
      const current = await findWorkflowStatus.get(id);
      if (!current) return c.json({ error: "Status not found" }, 404);
      const problem = await iconChoiceError(icon, false);
      if (problem) return c.json({ error: problem }, 400);
      if (wanted === true && !current.private) {
        if (id === "open") {
          return c.json({ error: "New posts start in this status, so it stays public." }, 400);
        }
        const used = (await publicUse.get(id))?.n ?? 0;
        if (used > 0) {
          return c.json(
            { error: `${plural(used)} this as its status. Move ${them(used)} first.` },
            400,
          );
        }
        if (((await publicLeft.get(id))?.n ?? 0) === 0) {
          return c.json({ error: "Keep at least one public status." }, 400);
        }
      }
      if (wanted === false && current.private) {
        const used = (await privateUse.get(id))?.n ?? 0;
        if (used > 0) {
          return c.json(
            {
              error: `${plural(used)} this as a private status. Clear it from ${them(used)} first.`,
            },
            400,
          );
        }
      }
      const status = await update.get(
        name,
        icon,
        color.toLowerCase(),
        flag(wanted),
        flag(roadmap),
        description ?? null,
        id,
      );
      if (!status) return c.json({ error: "Status not found" }, 404);
      return c.json(status);
    },
  );
