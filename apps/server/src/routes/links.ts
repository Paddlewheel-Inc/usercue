import { vValidator } from "@hono/valibot-validator";
import { LINK_LIMITS, LINK_PLACEMENTS, linkUrlError } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { iconChoiceError } from "../icons";
import {
  allLinks,
  createLink,
  deleteLink,
  findLink,
  reorderLinks,
  updateLink,
  visibleLinks,
} from "../links";
import { type AppEnv, requirePermission } from "../middleware";
import { hasPermission } from "../roles";

const label = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(LINK_LIMITS.label));
const url = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1),
  v.maxLength(LINK_LIMITS.url),
  v.check((value) => linkUrlError(value) === null, "Links must start with http:// or https://"),
);
const icon = v.pipe(v.string(), v.trim(), v.maxLength(200));
const placement = v.picklist(LINK_PLACEMENTS);
const idParam = v.object({ id: v.pipe(v.string(), v.regex(/^\d+$/)) });

export const links = new Hono<AppEnv>()
  .get("/", async (c) => {
    const user = c.get("user");
    const staff = Boolean(user && !user.suspended && hasPermission(user.permissions, "dashboard"));
    return c.json(await visibleLinks(staff));
  })

  .get("/manage", requirePermission("manage_settings"), async (c) => c.json(await allLinks()))

  .post(
    "/",
    requirePermission("manage_settings"),
    vValidator("json", v.object({ label, url, icon: v.optional(icon, ""), placement })),
    async (c) => {
      const body = c.req.valid("json");
      const problem = await iconChoiceError(body.icon, true);
      if (problem) return c.json({ error: problem }, 400);
      const link = await createLink(body, LINK_LIMITS.count);
      if (!link) {
        return c.json(
          { error: `You can add up to ${LINK_LIMITS.count} links. Delete one to add another.` },
          409,
        );
      }
      await recordAudit(c, "links.created", `Added the ${link.label} link`);
      return c.json(link, 201);
    },
  )

  .put(
    "/order",
    requirePermission("manage_settings"),
    vValidator(
      "json",
      v.object({
        ids: v.pipe(v.array(v.pipe(v.number(), v.integer())), v.maxLength(LINK_LIMITS.count * 2)),
      }),
    ),
    async (c) => {
      if (!(await reorderLinks(c.req.valid("json").ids))) {
        return c.json({ error: "Send every link id once" }, 400);
      }
      return c.json(await allLinks());
    },
  )

  .patch(
    "/:id",
    requirePermission("manage_settings"),
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        label: v.optional(label),
        url: v.optional(url),
        icon: v.optional(icon),
        placement: v.optional(placement),
      }),
    ),
    async (c) => {
      const id = Number(c.req.valid("param").id);
      const current = await findLink(id);
      if (!current) return c.json({ error: "Link not found" }, 404);
      const body = c.req.valid("json");
      const next = {
        label: body.label ?? current.label,
        url: body.url ?? current.url,
        icon: body.icon ?? current.icon,
        placement: body.placement ?? current.placement,
      };
      if (body.icon !== undefined) {
        const problem = await iconChoiceError(body.icon, true);
        if (problem) return c.json({ error: problem }, 400);
      }
      const link = await updateLink(id, next);
      if (!link) return c.json({ error: "Link not found" }, 404);
      await recordAudit(c, "links.updated", `Changed the ${link.label} link`);
      return c.json(link);
    },
  )

  .delete("/:id", requirePermission("manage_settings"), vValidator("param", idParam), async (c) => {
    const id = Number(c.req.valid("param").id);
    if (!(await deleteLink(id))) return c.json({ error: "Link not found" }, 404);
    await recordAudit(c, "links.deleted", `Deleted link ${id}`);
    return c.json({ ok: true });
  });
