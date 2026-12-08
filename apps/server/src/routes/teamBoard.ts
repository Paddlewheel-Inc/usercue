import { vValidator } from "@hono/valibot-validator";
import { TEAM_BOARD_LIMITS } from "@usercue/shared";
import { type Context, Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, rateLimit, requirePermission } from "../middleware";
import { hasPermission } from "../roles";

interface NoteRow {
  id: number;
  author_id: number | null;
  author_name: string;
  author_avatar: string;
  body: string;
  pinned: number;
  created_at: number;
  edited_at: number | null;
}

const listNotes = db.query<NoteRow>(
  `SELECT n.id, n.author_id, n.author_name, COALESCE(u.avatar_url, '') AS author_avatar,
          n.body, n.pinned, n.created_at, n.edited_at
   FROM team_board n LEFT JOIN users u ON u.id = n.author_id
   ORDER BY n.pinned DESC, n.created_at DESC, n.id DESC
   LIMIT ${TEAM_BOARD_LIMITS.shown}`,
);
const findNote = db.query<{ id: number; author_id: number | null; pinned: number }>(
  "SELECT id, author_id, pinned FROM team_board WHERE id = ?",
);
const insertNote = db.query<{ id: number }>(
  "INSERT INTO team_board (author_id, author_name, body) VALUES (?, ?, ?) RETURNING id",
);
const editNote = db.query(
  "UPDATE team_board SET body = ?, edited_at = EXTRACT(EPOCH FROM NOW())::BIGINT WHERE id = ?",
);
const pinNote = db.query("UPDATE team_board SET pinned = ? WHERE id = ?");
const countPinned = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM team_board WHERE pinned = 1",
);
const deleteNote = db.query("DELETE FROM team_board WHERE id = ?");

const idParam = v.object({ id: v.pipe(v.string(), v.regex(/^\d{1,9}$/), v.transform(Number)) });
const noteBody = v.pipe(
  v.string(),
  v.transform((value) => value.replaceAll("\0", "").trim()),
  v.minLength(1, "Write something first."),
  v.maxLength(TEAM_BOARD_LIMITS.body),
);

const moderates = (c: Context<AppEnv>) => {
  const user = c.get("user");
  return Boolean(
    user &&
      (hasPermission(user.permissions, "manage_staff") ||
        hasPermission(user.permissions, "manage_settings")),
  );
};

async function board(c: Context<AppEnv>) {
  const user = c.get("user");
  const rows = await listNotes.all();
  return {
    canModerate: moderates(c),
    notes: rows.map((row) => ({
      id: row.id,
      authorName: row.author_name,
      authorAvatar: row.author_avatar || null,
      body: row.body,
      pinned: row.pinned === 1,
      own: row.author_id !== null && row.author_id === user?.id,
      createdAt: row.created_at,
      editedAt: row.edited_at,
    })),
  };
}

export const teamBoard = new Hono<AppEnv>()
  .use(requirePermission("dashboard"))
  .get("/", async (c) => c.json(await board(c)))

  .post("/", rateLimit(20, 60), vValidator("json", v.object({ body: noteBody })), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Sign in first" }, 401);
    await insertNote.run(user.id, user.name, c.req.valid("json").body);
    return c.json(await board(c), 201);
  })

  .patch(
    "/:id",
    vValidator("param", idParam),
    vValidator("json", v.object({ body: v.optional(noteBody), pinned: v.optional(v.boolean()) })),
    async (c) => {
      const { id } = c.req.valid("param");
      const patch = c.req.valid("json");
      const user = c.get("user");
      const note = await findNote.get(id);
      if (!note) return c.json({ error: "Note not found" }, 404);
      if (patch.body !== undefined) {
        if (note.author_id !== user?.id) {
          return c.json({ error: "Only the person who wrote a note can edit it." }, 403);
        }
        await editNote.run(patch.body, id);
      }
      if (patch.pinned !== undefined && (note.pinned === 1) !== patch.pinned) {
        if (patch.pinned && ((await countPinned.get())?.n ?? 0) >= TEAM_BOARD_LIMITS.pinned) {
          return c.json(
            { error: `Up to ${TEAM_BOARD_LIMITS.pinned} notes can be pinned. Unpin one first.` },
            400,
          );
        }
        await pinNote.run(patch.pinned ? 1 : 0, id);
      }
      return c.json(await board(c));
    },
  )

  .delete("/:id", vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const user = c.get("user");
    const note = await findNote.get(id);
    if (!note) return c.json({ error: "Note not found" }, 404);
    const own = note.author_id !== null && note.author_id === user?.id;
    if (!own && !moderates(c)) {
      return c.json({ error: "Only the author or a staff manager can delete this note." }, 403);
    }
    await deleteNote.run(id);
    if (!own) await recordAudit(c, "team_board.deleted", "Deleted a note on the team board");
    return c.json(await board(c));
  });
