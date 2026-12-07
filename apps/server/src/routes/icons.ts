import { vValidator } from "@hono/valibot-validator";
import { CUSTOM_ICON_LIMITS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import {
  addCustomIcon,
  deleteCustomIcon,
  iconChoiceError,
  listCustomIcons,
  setBoardIcon,
} from "../icons";
import { type AppEnv, requirePermission } from "../middleware";

const manageIcons = requirePermission("manage_settings", "manage_boards", "manage_roles");

export const icons = new Hono<AppEnv>()
  .get("/", requirePermission("dashboard"), async (c) => c.json(await listCustomIcons()))

  .post(
    "/",
    manageIcons,
    vValidator(
      "json",
      v.object({
        name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(CUSTOM_ICON_LIMITS.name)),
        url: v.pipe(v.string(), v.trim(), v.maxLength(200)),
      }),
    ),
    async (c) => {
      const { name, url } = c.req.valid("json");
      const result = await addCustomIcon(name, url, c.get("user")?.id ?? null);
      if ("error" in result) return c.json({ error: result.error }, result.status);
      await recordAudit(c, "icons.created", `Added the ${name} icon`);
      return c.json(result.icon, 201);
    },
  )

  .delete(
    "/:id",
    manageIcons,
    vValidator("param", v.object({ id: v.pipe(v.string(), v.regex(/^\d+$/)) })),
    async (c) => {
      const id = Number(c.req.valid("param").id);
      if (!(await deleteCustomIcon(id))) return c.json({ error: "Icon not found" }, 404);
      await recordAudit(c, "icons.deleted", `Deleted icon ${id}`);
      return c.json({ ok: true });
    },
  )

  .put(
    "/boards/:slug",
    requirePermission("manage_boards"),
    vValidator("param", v.object({ slug: v.string() })),
    vValidator("json", v.object({ icon: v.pipe(v.string(), v.trim(), v.maxLength(200)) })),
    async (c) => {
      const { slug } = c.req.valid("param");
      const { icon } = c.req.valid("json");
      const problem = await iconChoiceError(icon, true);
      if (problem) return c.json({ error: problem }, 400);
      const board = await setBoardIcon(slug, icon);
      if (!board) return c.json({ error: "Board not found" }, 404);
      return c.json(board);
    },
  );
