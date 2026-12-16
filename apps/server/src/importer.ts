import { type BoardField, checkFieldValue, guessCategory, LIMITS } from "@usercue/shared";
import { runAutoReplies } from "./autoreplies";
import { boardFields } from "./boardForm";
import { db } from "./db";
import { createIntakePost } from "./intake";
import { clip, textToHtml } from "./text";
import { listPublicWorkflow } from "./workflow";

const TAG_NAME_LIMIT = 24;
const BOARD_NAME_LIMIT = 40;
const DEFAULT_AUTHOR = "Imported";

export interface ImportedPost {
  title: string;
  body: string;
  status: string;
  board: string;
  authorName: string;
  authorEmail: string;
  votes: number;
  createdAt: number | null;
  tags: string[];
  fields?: Record<string, string>;
}

export interface ImportOptions {
  board?: string;
  origin?: string;
  confirmLegacy?: boolean;
}

const CHECKED = new Set(["yes", "y", "true", "1", "x", "on", "checked"]);
const UNCHECKED = new Set(["no", "n", "false", "0", "off", "unchecked"]);

export function importAnswer(
  field: BoardField,
  raw: string,
): { ok: true; value: string | null } | { ok: false } {
  const text = raw.trim();
  if (!text) return { ok: true, value: null };
  let input: string | boolean = text;
  if (field.kind === "checkbox") {
    const key = text.toLowerCase();
    if (UNCHECKED.has(key)) return { ok: true, value: null };
    if (!CHECKED.has(key)) return { ok: false };
    input = true;
  } else if (field.kind === "select") {
    input = field.options.find((option) => option.toLowerCase() === text.toLowerCase()) ?? text;
  }
  const check = checkFieldValue({ ...field, required: false }, input);
  return check.ok ? { ok: true, value: check.value } : { ok: false };
}

const listBoards = db.query<{ id: number }>("SELECT id FROM boards ORDER BY id LIMIT 1");
const findBoard = db.query<{ id: number }>("SELECT id FROM boards WHERE slug = ?");
const upsertBoard = db.query<{ id: number }>(
  `INSERT INTO boards (slug, name) VALUES (?, ?)
   ON CONFLICT (slug) DO UPDATE SET name = boards.name
   RETURNING id`,
);
const findTag = db.query<{ id: number }>("SELECT id FROM tags WHERE lower(name) = lower(?)");
const insertTag = db.query(
  "INSERT INTO tags (name, color) VALUES (?, 'stone') ON CONFLICT DO NOTHING",
);
const findUser = db.query<{ id: number }>("SELECT id FROM users WHERE lower(email) = ?");
const findDuplicate = db.query<{ id: number }>(
  `SELECT id FROM posts
   WHERE board_id = ? AND lower(title) = lower(?) AND created_at = ?
   LIMIT 1`,
);

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export class LegacyImportError extends Error {
  constructor() {
    super(
      "An earlier import of these rows did not record a board. Import them here anyway? This may create duplicates.",
    );
  }
}

const priorRows = db.query<{ row_number: number }>(
  `SELECT previous.row_number FROM feedback_import_rows previous
 WHERE previous.import_id=? AND previous.row_number>=? AND previous.row_number<?
 AND NOT EXISTS (SELECT 1 FROM feedback_import_rows current_row
 WHERE current_row.import_id=? AND current_row.row_number=previous.row_number)`,
);
export async function importPosts(
  rows: ImportedPost[],
  importId?: string,
  offset = 0,
  options: ImportOptions = {},
) {
  const workflow = await listPublicWorkflow.all();
  const boardIds = new Map<string, number>();
  const tagIds = new Map<string, number>();
  const userIds = new Map<string, number | null>();
  const chosenBoard = options.board ? ((await findBoard.get(options.board))?.id ?? null) : null;
  const fallbackBoard = chosenBoard ?? (await listBoards.get())?.id ?? null;
  const scopedId =
    importId && fallbackBoard !== null ? `board:${fallbackBoard}:${importId}` : undefined;
  const usesFallback = (row: ImportedPost) => !slugify(clip(row.board, BOARD_NAME_LIMIT));
  if (importId && scopedId && !options.confirmLegacy && rows.some(usesFallback)) {
    const legacy = await priorRows.all(importId, offset, offset + rows.length, scopedId);
    for (const entry of legacy) {
      const row = rows[entry.row_number - offset];
      if (row && usesFallback(row) && row.createdAt === null) throw new LegacyImportError();
    }
  }
  const fieldsByBoard = new Map<number, BoardField[]>();

  const answersFor = async (boardId: number, raw: Record<string, string> | undefined) => {
    const values: { fieldId: number; value: string }[] = [];
    let invalid = 0;
    if (!raw || !Object.keys(raw).length) return { values, invalid };
    let fields = fieldsByBoard.get(boardId);
    if (!fields) {
      fields = await boardFields(boardId);
      fieldsByBoard.set(boardId, fields);
    }
    for (const field of fields) {
      const text = raw[String(field.id)];
      if (text === undefined) continue;
      const answer = importAnswer(field, text);
      if (!answer.ok) invalid += 1;
      else if (answer.value !== null) values.push({ fieldId: field.id, value: answer.value });
    }
    return { values, invalid };
  };

  const resolveStatus = (label: string): string => {
    const text = label.trim().toLowerCase();
    const exact = workflow.find(
      (status) => status.id.toLowerCase() === text || status.name.toLowerCase() === text,
    );
    if (exact) return exact.id;
    const category = guessCategory(label);
    return workflow.find((status) => status.category === category)?.id ?? workflow[0]?.id ?? "open";
  };

  const resolveBoard = async (name: string): Promise<number | null> => {
    const label = clip(name, BOARD_NAME_LIMIT);
    const slug = slugify(label);
    if (!slug) return fallbackBoard;
    const known = boardIds.get(slug);
    if (known !== undefined) return known;
    const board = await upsertBoard.get(slug, label);
    if (board) boardIds.set(slug, board.id);
    return board?.id ?? fallbackBoard;
  };

  const resolveTag = async (name: string): Promise<number | null> => {
    const label = clip(name, TAG_NAME_LIMIT);
    if (!label) return null;
    const key = label.toLowerCase();
    const known = tagIds.get(key);
    if (known !== undefined) return known;
    let tag = await findTag.get(label);
    if (!tag) {
      await insertTag.run(label);
      tag = await findTag.get(label);
    }
    if (tag) tagIds.set(key, tag.id);
    return tag?.id ?? null;
  };

  const resolveUser = async (email: string): Promise<number | null> => {
    const key = email.trim().toLowerCase();
    if (!key) return null;
    if (!userIds.has(key)) userIds.set(key, (await findUser.get(key))?.id ?? null);
    return userIds.get(key) ?? null;
  };

  let created = 0;
  let skipped = 0;
  let invalidAnswers = 0;
  for (const [index, row] of rows.entries()) {
    const title = clip(row.title, LIMITS.title);
    const boardId = await resolveBoard(row.board);
    if (!title || boardId === null) {
      skipped += 1;
      continue;
    }
    if (row.createdAt !== null && (await findDuplicate.get(boardId, title, row.createdAt))) {
      skipped += 1;
      continue;
    }
    const tags: number[] = [];
    for (const name of row.tags.slice(0, 8)) {
      const id = await resolveTag(name);
      if (id !== null && !tags.includes(id)) tags.push(id);
    }
    const answers = await answersFor(boardId, row.fields);
    const rowKey = usesFallback(row) ? scopedId : importId;
    const id = await createIntakePost(
      {
        boardId,
        title,
        body: textToHtml(row.body),
        authorName: clip(row.authorName, LIMITS.name) || DEFAULT_AUTHOR,
        authorId: await resolveUser(row.authorEmail),
        status: resolveStatus(row.status),
        createdAt: row.createdAt ?? undefined,
        tagIds: tags,
        importedVotes: row.votes,
        fieldValues: answers.values,
      },
      rowKey ? { importId: rowKey, number: offset + index } : undefined,
    );
    if (id === null) skipped += 1;
    else {
      created += 1;
      invalidAnswers += answers.invalid;
      if (tags.length && options.origin) {
        await runAutoReplies(id, options.origin, { imported: true });
      }
    }
  }
  return { created, skipped, invalidAnswers };
}
