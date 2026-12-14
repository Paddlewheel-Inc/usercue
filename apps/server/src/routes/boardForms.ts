import { FIELD_KINDS, FIELD_LIMITS, LIMITS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { loadBoardForm } from "../boardForm";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";
import { vValidator } from "../validator";
import { canViewBoard, viewerOf } from "../visibility";

const limit = (max: number) => v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(max));

const fieldInput = v.object({
  id: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
  kind: v.picklist(FIELD_KINDS),
  label: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(FIELD_LIMITS.label)),
  help: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(FIELD_LIMITS.help)), ""),
  required: v.optional(v.boolean(), false),
  staffOnly: v.optional(v.boolean(), false),
  options: v.optional(
    v.pipe(
      v.array(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(FIELD_LIMITS.option))),
      v.maxLength(FIELD_LIMITS.options),
    ),
    [],
  ),
});

const formInput = v.object({
  template: v.pipe(v.string(), v.maxLength(FIELD_LIMITS.template)),
  form: v.boolean(),
  titlePattern: v.pipe(v.string(), v.trim(), v.maxLength(FIELD_LIMITS.titlePattern)),
  requirements: v.object({
    titleMin: limit(LIMITS.title),
    titleMax: limit(LIMITS.title),
    bodyMin: limit(LIMITS.body),
    bodyMax: limit(LIMITS.body),
    bodyRequired: v.optional(v.boolean(), false),
  }),
  fields: v.pipe(v.array(fieldInput), v.maxLength(FIELD_LIMITS.count)),
});

type FormInput = v.InferOutput<typeof formInput>;

const slugParam = v.object({ slug: v.pipe(v.string(), v.maxLength(80)) });

const updateBoard = db.query(
  `UPDATE boards SET post_template = $template, form_mode = $form, form_title = $title,
     title_min = $titleMin, title_max = $titleMax, body_min = $bodyMin, body_max = $bodyMax,
     body_required = $bodyRequired
   WHERE id = $id`,
);
const listFieldIds = db.query<{ id: number }>("SELECT id FROM board_fields WHERE board_id = ?");
const deleteField = db.query("DELETE FROM board_fields WHERE id = ? AND board_id = ?");
const updateField = db.query(
  `UPDATE board_fields SET kind = $kind, label = $label, help = $help, required = $required,
     staff_only = $staffOnly, options = $options, position = $position
   WHERE id = $id AND board_id = $board`,
);
const insertField = db.query(
  `INSERT INTO board_fields (board_id, kind, label, help, required, staff_only, options, position)
   VALUES ($board, $kind, $label, $help, $required, $staffOnly, $options, $position)`,
);

function problem(input: FormInput): string | null {
  const { titleMin, titleMax, bodyMin, bodyMax } = input.requirements;
  if (titleMax && titleMin > titleMax) return "The title minimum is above its maximum.";
  if (bodyMax && bodyMin > bodyMax) return "The description minimum is above its maximum.";
  const labels = new Set<string>();
  for (const field of input.fields) {
    const key = field.label.toLowerCase();
    if (labels.has(key)) return `Two fields are called “${field.label}”. Give each a new name.`;
    labels.add(key);
    if (field.kind === "select") {
      if (field.options.length < 2) return `Give “${field.label}” at least two options.`;
      if (new Set(field.options).size !== field.options.length) {
        return `“${field.label}” has the same option twice.`;
      }
    }
  }
  if (input.form && !input.fields.length) return "Add at least one field before showing a form.";
  return null;
}

export const boardForms = new Hono<AppEnv>()
  .get("/:slug/form", vValidator("param", slugParam), async (c) => {
    const { slug } = c.req.valid("param");
    const form = (await canViewBoard(viewerOf(c), slug)) ? await loadBoardForm(slug) : null;
    if (!form) return c.json({ error: "Board not found" }, 404);
    return c.json(form);
  })

  .put(
    "/:slug/form",
    requirePermission("manage_boards"),
    vValidator("param", slugParam),
    vValidator("json", formInput),
    async (c) => {
      const input = c.req.valid("json");
      const current = await loadBoardForm(c.req.valid("param").slug);
      if (!current) return c.json({ error: "Board not found" }, 404);
      const error = problem(input);
      if (error) return c.json({ error }, 400);
      const existing = new Set((await listFieldIds.all(current.boardId)).map((row) => row.id));
      if (input.fields.some((field) => field.id !== undefined && !existing.has(field.id))) {
        return c.json({ error: "Field not found" }, 404);
      }

      await db.transaction(async () => {
        await updateBoard.run({
          id: current.boardId,
          template: input.template.replace(/\r\n?/g, "\n").trimEnd(),
          form: input.form ? 1 : 0,
          title: input.titlePattern,
          ...input.requirements,
          bodyRequired: input.requirements.bodyRequired ? 1 : 0,
        });
        const kept = new Set(input.fields.flatMap((field) => (field.id ? [field.id] : [])));
        for (const id of existing) {
          if (!kept.has(id)) await deleteField.run(id, current.boardId);
        }
        for (const [position, field] of input.fields.entries()) {
          const values = {
            board: current.boardId,
            kind: field.kind,
            label: field.label,
            help: field.help,
            required: field.required ? 1 : 0,
            staffOnly: field.staffOnly ? 1 : 0,
            options: JSON.stringify(field.kind === "select" ? field.options : []),
            position,
          };
          if (field.id) await updateField.run({ ...values, id: field.id });
          else await insertField.run(values);
        }
      });

      await recordAudit(
        c,
        "board.form_updated",
        `Updated the post form for “${current.boardName}”`,
      );
      const saved = await loadBoardForm(current.board);
      return c.json(saved ?? current);
    },
  );
