import { AUTOMOD_ACTIONS, AUTOMOD_LIMITS, AUTOMOD_TARGETS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { readPattern } from "../automod";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";
import { vValidator } from "../validator";

interface RuleRow {
  id: number;
  pattern: string;
  applies_to: (typeof AUTOMOD_TARGETS)[number];
  action: (typeof AUTOMOD_ACTIONS)[number];
  enabled: number;
}

const COLUMNS = "id, pattern, applies_to, action, enabled";
const listRules = db.query<RuleRow>(`SELECT ${COLUMNS} FROM automod_rules ORDER BY id`);
const findRule = db.query<RuleRow>(`SELECT ${COLUMNS} FROM automod_rules WHERE id = ?`);
const countRules = db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM automod_rules");
const readDefaults = db.query<{ automod_defaults: number }>(
  "SELECT automod_defaults FROM workspace WHERE id = 1",
);
const saveDefaults = db.query("UPDATE workspace SET automod_defaults = ? WHERE id = 1");
const insertRule = db.query(
  "INSERT INTO automod_rules (pattern, applies_to, action) VALUES (?, ?, ?)",
);
const updateRule = db.query(
  "UPDATE automod_rules SET pattern = ?, applies_to = ?, action = ?, enabled = ? WHERE id = ?",
);
const deleteRule = db.query("DELETE FROM automod_rules WHERE id = ?");

const idParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});
const pattern = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(AUTOMOD_LIMITS.pattern));

async function payload() {
  return {
    defaults: (await readDefaults.get())?.automod_defaults === 1,
    rules: (await listRules.all()).map((row) => ({
      id: row.id,
      pattern: row.pattern,
      appliesTo: row.applies_to,
      action: row.action,
      enabled: row.enabled === 1,
    })),
  };
}

export const automod = new Hono<AppEnv>()
  .use(requirePermission("manage_settings"))

  .get("/", async (c) => c.json(await payload()))

  .patch("/", vValidator("json", v.object({ defaults: v.boolean() })), async (c) => {
    const { defaults } = c.req.valid("json");
    await saveDefaults.run(defaults ? 1 : 0);
    await recordAudit(
      c,
      "automod.defaults",
      defaults ? "Turned on the default automod list" : "Turned off the default automod list",
    );
    return c.json(await payload());
  })

  .post(
    "/rules",
    vValidator(
      "json",
      v.object({
        pattern,
        appliesTo: v.optional(v.picklist(AUTOMOD_TARGETS), "all"),
        action: v.optional(v.picklist(AUTOMOD_ACTIONS), "block"),
      }),
    ),
    async (c) => {
      const input = c.req.valid("json");
      if (((await countRules.get())?.n ?? 0) >= AUTOMOD_LIMITS.count) {
        return c.json({ error: `You can have up to ${AUTOMOD_LIMITS.count} automod rules.` }, 400);
      }
      const checked = await readPattern(input.pattern);
      if ("error" in checked) return c.json({ error: checked.error }, 400);
      await insertRule.run(checked.pattern, input.appliesTo, input.action);
      await recordAudit(c, "automod.created", `Added automod rule “${checked.pattern}”`);
      return c.json(await payload(), 201);
    },
  )

  .patch(
    "/rules/:id",
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        pattern: v.optional(pattern),
        appliesTo: v.optional(v.picklist(AUTOMOD_TARGETS)),
        action: v.optional(v.picklist(AUTOMOD_ACTIONS)),
        enabled: v.optional(v.boolean()),
      }),
    ),
    async (c) => {
      const { id } = c.req.valid("param");
      const patch = c.req.valid("json");
      const current = await findRule.get(id);
      if (!current) return c.json({ error: "Rule not found" }, 404);
      const checked =
        patch.pattern === undefined
          ? { pattern: current.pattern }
          : await readPattern(patch.pattern);
      if ("error" in checked) return c.json({ error: checked.error }, 400);
      await updateRule.run(
        checked.pattern,
        patch.appliesTo ?? current.applies_to,
        patch.action ?? current.action,
        (patch.enabled ?? current.enabled === 1) ? 1 : 0,
        id,
      );
      await recordAudit(c, "automod.updated", `Changed automod rule “${checked.pattern}”`);
      return c.json(await payload());
    },
  )

  .delete("/rules/:id", vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const current = await findRule.get(id);
    if (!current) return c.json({ error: "Rule not found" }, 404);
    await deleteRule.run(id);
    await recordAudit(c, "automod.deleted", `Removed automod rule “${current.pattern}”`);
    return c.json(await payload());
  });
