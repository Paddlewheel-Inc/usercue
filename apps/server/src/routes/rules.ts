import { vValidator } from "@hono/valibot-validator";
import { RULE_LIMITS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";
import { boardVisibleSql, viewerOf, viewerParams } from "../visibility";

const title = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(RULE_LIMITS.title));
const body = v.pipe(v.string(), v.trim(), v.maxLength(RULE_LIMITS.body));
const tagId = v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1)));
const boardId = v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1)));
const idParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});

interface RuleRow {
  id: number;
  title: string;
  body: string;
  tag_id: number | null;
  board_id: number | null;
}

const listRules = db.query<RuleRow>(
  `SELECT r.id, r.title, r.body, r.tag_id, r.board_id FROM suggestion_rules r
   WHERE r.board_id IS NULL
      OR EXISTS (SELECT 1 FROM boards b WHERE b.id = r.board_id AND ${boardVisibleSql("b")})
   ORDER BY r.position, r.id`,
);
const findRule = db.query<RuleRow>(
  "SELECT id, title, body, tag_id, board_id FROM suggestion_rules WHERE id = ?",
);
const countRules = db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM suggestion_rules");
const tagExists = db.query<{ id: number }>("SELECT id FROM tags WHERE id = ?");
const boardExists = db.query<{ id: number }>("SELECT id FROM boards WHERE id = ?");
const insertRule = db.query<RuleRow>(
  `INSERT INTO suggestion_rules (title, body, tag_id, board_id, position)
   VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM suggestion_rules))
   RETURNING id, title, body, tag_id, board_id`,
);
const updateRule = db.query<RuleRow>(
  `UPDATE suggestion_rules SET title = ?, body = ?, tag_id = ?, board_id = ?
   WHERE id = ? RETURNING id, title, body, tag_id, board_id`,
);
const deleteRule = db.query("DELETE FROM suggestion_rules WHERE id = ?");
const applicableRules = db.query<{ id: number }>(
  `SELECT id FROM suggestion_rules
   WHERE (tag_id IS NULL
      OR tag_id IN (SELECT value::int FROM jsonb_array_elements_text($tags::jsonb)))
     AND (board_id IS NULL OR board_id = $board::int)`,
);

const serialize = (row: RuleRow) => ({
  id: row.id,
  title: row.title,
  body: row.body,
  tagId: row.tag_id,
  boardId: row.board_id,
});

export async function requiredRuleIds(tagIds: number[], board: number): Promise<number[]> {
  const rows = await applicableRules.all({ tags: JSON.stringify(tagIds), board });
  return rows.map((row) => row.id);
}

const canManageRules = requirePermission("manage_settings");

export const rules = new Hono<AppEnv>()
  .get("/", async (c) => c.json((await listRules.all(viewerParams(viewerOf(c)))).map(serialize)))

  .post(
    "/",
    canManageRules,
    vValidator(
      "json",
      v.object({
        title,
        body: v.optional(body, ""),
        tagId: v.optional(tagId),
        boardId: v.optional(boardId),
      }),
    ),
    async (c) => {
      const input = c.req.valid("json");
      if (((await countRules.get())?.n ?? 0) >= RULE_LIMITS.count) {
        return c.json({ error: `You can have up to ${RULE_LIMITS.count} rules.` }, 400);
      }
      const tag = input.tagId ?? null;
      if (tag !== null && !(await tagExists.get(tag))) {
        return c.json({ error: "Tag not found" }, 404);
      }
      const board = input.boardId ?? null;
      if (board !== null && !(await boardExists.get(board))) {
        return c.json({ error: "Board not found" }, 404);
      }
      const row = await insertRule.get(input.title, input.body, tag, board);
      if (!row) return c.json({ error: "Could not create the rule." }, 500);
      await recordAudit(c, "rule.created", `Added suggestion rule “${row.title}”`);
      return c.json(serialize(row), 201);
    },
  )

  .patch(
    "/:id",
    canManageRules,
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        title: v.optional(title),
        body: v.optional(body),
        tagId: v.optional(tagId),
        boardId: v.optional(boardId),
      }),
    ),
    async (c) => {
      const { id } = c.req.valid("param");
      const patch = c.req.valid("json");
      const current = await findRule.get(id);
      if (!current) return c.json({ error: "Rule not found" }, 404);
      const tag = patch.tagId === undefined ? current.tag_id : patch.tagId;
      if (tag !== null && !(await tagExists.get(tag))) {
        return c.json({ error: "Tag not found" }, 404);
      }
      const board = patch.boardId === undefined ? current.board_id : patch.boardId;
      if (board !== null && !(await boardExists.get(board))) {
        return c.json({ error: "Board not found" }, 404);
      }
      const row = await updateRule.get(
        patch.title ?? current.title,
        patch.body ?? current.body,
        tag,
        board,
        id,
      );
      if (!row) return c.json({ error: "Rule not found" }, 404);
      await recordAudit(c, "rule.updated", `Updated suggestion rule “${row.title}”`);
      return c.json(serialize(row));
    },
  )

  .delete("/:id", canManageRules, vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const current = await findRule.get(id);
    if (!current) return c.json({ error: "Rule not found" }, 404);
    await deleteRule.run(id);
    await recordAudit(c, "rule.deleted", `Removed suggestion rule “${current.title}”`);
    return c.json({ ok: true });
  });
