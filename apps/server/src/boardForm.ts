import {
  type BoardField,
  buildFormBody,
  buildFormTitle,
  checkFieldValue,
  type FieldValue,
  isFieldKind,
  LIMITS,
  type PostFieldValue,
  type PostRequirements,
  readFieldValue,
} from "@usercue/shared";
import { db } from "./db";

interface BoardFormRow {
  id: number;
  slug: string;
  name: string;
  post_template: string;
  form_mode: number;
  form_title: string;
  title_min: number;
  title_max: number;
  body_min: number;
  body_max: number;
  body_required: number;
}

interface FieldRow {
  id: number;
  kind: string;
  label: string;
  help: string;
  required: number;
  staff_only: number;
  options: string;
}

export interface BoardForm {
  boardId: number;
  board: string;
  boardName: string;
  template: string;
  form: boolean;
  titlePattern: string;
  requirements: PostRequirements;
  fields: BoardField[];
}

const BOARD_COLUMNS =
  "id, slug, name, post_template, form_mode, form_title, title_min, title_max, body_min, body_max, body_required";

const findBoard = db.query<BoardFormRow>(`SELECT ${BOARD_COLUMNS} FROM boards WHERE slug = ?`);
const listFields = db.query<FieldRow>(
  "SELECT id, kind, label, help, required, staff_only, options FROM board_fields WHERE board_id = ? ORDER BY position, id",
);
const insertValue = db.query(
  "INSERT INTO post_field_values (post_id, field_id, value) VALUES (?, ?, ?)",
);

function readOptions(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function serializeField(row: FieldRow): BoardField {
  return {
    id: row.id,
    kind: isFieldKind(row.kind) ? row.kind : "short_text",
    label: row.label,
    help: row.help,
    required: row.required === 1,
    staffOnly: row.staff_only === 1,
    options: readOptions(row.options),
  };
}

export async function boardFields(boardId: number): Promise<BoardField[]> {
  return (await listFields.all(boardId)).map(serializeField);
}

export async function loadBoardForm(slug: string): Promise<BoardForm | null> {
  const row = await findBoard.get(slug);
  if (!row) return null;
  return {
    boardId: row.id,
    board: row.slug,
    boardName: row.name,
    template: row.post_template,
    form: row.form_mode === 1,
    titlePattern: row.form_title,
    requirements: {
      titleMin: row.title_min,
      titleMax: row.title_max,
      bodyMin: row.body_min,
      bodyMax: row.body_max,
      bodyRequired: row.body_required === 1,
    },
    fields: await boardFields(row.id),
  };
}

export type FieldInput = Record<string, FieldValue | null | undefined>;

export type PreparedPost =
  | { ok: true; title: string; body: string | null; values: { fieldId: number; value: string }[] }
  | { ok: false; error: string };

export function preparePost(
  form: BoardForm,
  input: { title: string | undefined; body: string; fields: FieldInput | undefined },
  options: { enforceRequired: boolean },
): PreparedPost {
  const raw = input.fields ?? {};
  const known = new Set(form.fields.map((field) => String(field.id)));
  if (Object.keys(raw).some((key) => !known.has(key))) {
    return { ok: false, error: "Unknown field." };
  }
  const values: { fieldId: number; value: string }[] = [];
  const answers: Record<string, FieldValue> = {};
  for (const field of form.fields) {
    const check = checkFieldValue(
      options.enforceRequired ? field : { ...field, required: false },
      raw[String(field.id)],
    );
    if (!check.ok) return { ok: false, error: check.error };
    if (check.value === null) continue;
    values.push({ fieldId: field.id, value: check.value });
    answers[String(field.id)] = readFieldValue(field.kind, check.value);
  }

  let title = input.title?.trim() ?? "";
  let body: string | null = null;
  if (form.form) {
    if (form.titlePattern.trim()) {
      const built = buildFormTitle(form.titlePattern, form.fields, answers, LIMITS.title);
      if (built) title = built;
    }
    if (form.template.trim()) body = buildFormBody(form.template, form.fields, answers);
  }
  if (!title) return { ok: false, error: "Title is required." };
  if (title.length > LIMITS.title) {
    return { ok: false, error: `The title can be up to ${LIMITS.title} characters.` };
  }
  return { ok: true, title, body, values };
}

export async function saveFieldValues(
  postId: number,
  values: { fieldId: number; value: string }[],
) {
  for (const item of values) await insertValue.run(postId, item.fieldId, item.value);
}

export function fieldValuesSql(postId: string) {
  return `COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', f.id, 'label', f.label, 'kind', f.kind, 'value', fv.value, 'staffOnly', f.staff_only = 1) ORDER BY f.position, f.id)
    FROM post_field_values fv
    JOIN board_fields f ON f.id = fv.field_id
    WHERE fv.post_id = ${postId}
  ), '[]'::jsonb)`;
}

export function readPostFields(value: unknown): PostFieldValue[] {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as {
      id?: unknown;
      label?: unknown;
      kind?: unknown;
      value?: unknown;
      staffOnly?: unknown;
    };
    const id = Number(row.id);
    if (!Number.isSafeInteger(id) || typeof row.label !== "string") return [];
    if (typeof row.kind !== "string" || !isFieldKind(row.kind)) return [];
    if (typeof row.value !== "string") return [];
    return [
      {
        id,
        label: row.label,
        kind: row.kind,
        value: readFieldValue(row.kind, row.value),
        staffOnly: row.staffOnly === true,
      },
    ];
  });
}

export interface AnswerViewer {
  staff: boolean;
  userId: number | null;
}

export function visibleAnswers(
  fields: PostFieldValue[],
  viewer: AnswerViewer | "all",
  authorId: number | null,
): PostFieldValue[] {
  if (viewer === "all" || viewer.staff) return fields;
  const own = viewer.userId !== null && viewer.userId === authorId;
  return own ? fields : fields.filter((field) => !field.staffOnly);
}
