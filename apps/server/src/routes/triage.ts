import { priorityScore } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { runAutoReplies } from "../autoreplies";
import { db } from "../db";
import { mergePosts } from "../merge";
import { mergeHistory } from "../mergeAnswers";
import { type AppEnv, rateLimit, requirePermission, requireTeam } from "../middleware";
import { publicOrigin } from "../oauth";
import { hasPermission } from "../roles";
import { similarPosts } from "../similar";
import { tagProblem } from "../tagBoards";
import { optionalStepUpError } from "../two-factor";
import { vValidator } from "../validator";
import { mergeKeepsPrivacy, viewerOf } from "../visibility";
import { voteBudget } from "../voting";
import { emitWebhook } from "../webhooks";
import { triageEnabledFor } from "../workspace";

const NOTE_LIMIT = 2000;

interface NoteRow {
  id: number;
  author_id: number | null;
  author_name: string;
  body: string;
  created_at: number;
}

const idParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});
const noteParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
  noteId: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});
const similarQuery = v.object({
  q: v.pipe(v.string(), v.trim(), v.maxLength(300)),
});
const mergeBody = v.object({
  approved: v.optional(v.array(v.pipe(v.string(), v.length(64)))),
  targetId: v.pipe(v.number(), v.integer(), v.minValue(1)),
  tagIds: v.optional(
    v.pipe(v.array(v.pipe(v.number(), v.integer(), v.minValue(1))), v.maxLength(8)),
  ),
});
const noteBody = v.object({
  body: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(NOTE_LIMIT)),
});

const findPost = db.query<{
  id: number;
  board_id: number;
  title: string;
  vote_count: number;
  impact: number | null;
  effort: number | null;
}>("SELECT id, board_id, title, vote_count, impact, effort FROM posts WHERE id = ?");
const listNotes = db.query<NoteRow>(
  `SELECT id, author_id, author_name, body, created_at
   FROM post_notes
   WHERE post_id = ?
   ORDER BY created_at, id`,
);
const insertNote = db.query<NoteRow>(
  `INSERT INTO post_notes (post_id, author_id, author_name, body)
   VALUES (?, ?, ?, ?)
   RETURNING id, author_id, author_name, body, created_at`,
);
const findNote = db.query<NoteRow>(
  `SELECT id, author_id, author_name, body, created_at
   FROM post_notes
   WHERE id = ? AND post_id = ?`,
);
const deleteNote = db.query("DELETE FROM post_notes WHERE id = ?");

function serializeNote(row: NoteRow, viewer: { id: number; canManage: boolean }) {
  return {
    id: row.id,
    authorName: row.author_name,
    body: row.body,
    createdAt: row.created_at,
    canDelete: viewer.canManage || row.author_id === viewer.id,
  };
}

export const triage = new Hono<AppEnv>()
  .get("/similar", rateLimit(30, 60), vValidator("query", similarQuery), async (c) => {
    return c.json({ posts: await similarPosts(c.req.valid("query").q, viewerOf(c)) });
  })

  .get("/budget", async (c) => {
    return c.json(await voteBudget(c.get("visitorId"), c.get("user")?.id ?? null));
  })

  .get("/:id/triage", requireTeam, vValidator("param", idParam), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    const { id } = c.req.valid("param");
    const post = await findPost.get(id);
    if (!post || !(await triageEnabledFor(id))) return c.json({ error: "Not found" }, 404);
    const canManage = hasPermission(user.permissions, "manage_posts");
    return c.json({
      impact: post.impact,
      effort: post.effort,
      score: priorityScore(post.vote_count, post.impact, post.effort),
      notes: hasPermission(user.permissions, "view_team_notes")
        ? (await listNotes.all(id)).map((row) => serializeNote(row, { id: user.id, canManage }))
        : [],
    });
  })

  .post(
    "/:id/notes",
    requireTeam,
    requirePermission("view_team_notes"),
    rateLimit(30, 60),
    vValidator("param", idParam),
    vValidator("json", noteBody),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const { id } = c.req.valid("param");
      if (!(await findPost.get(id)) || !(await triageEnabledFor(id))) {
        return c.json({ error: "Not found" }, 404);
      }
      const row = await insertNote.get(id, user.id, user.name, c.req.valid("json").body);
      if (!row) return c.json({ error: "Could not save that note." }, 500);
      const canManage = hasPermission(user.permissions, "manage_posts");
      return c.json(serializeNote(row, { id: user.id, canManage }), 201);
    },
  )

  .delete("/:id/notes/:noteId", requireTeam, vValidator("param", noteParam), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    if (!hasPermission(user.permissions, "view_team_notes")) {
      return c.json({ error: "Forbidden" }, 403);
    }
    const { id, noteId } = c.req.valid("param");
    const note = await findNote.get(noteId, id);
    if (!note) return c.json({ error: "Not found" }, 404);
    const canManage = hasPermission(user.permissions, "manage_posts");
    if (!canManage && note.author_id !== user.id) return c.json({ error: "Forbidden" }, 403);
    await deleteNote.run(noteId);
    return c.json({ ok: true });
  })

  .get(
    "/:id/merge-history",
    requireTeam,
    requirePermission("manage_posts"),
    vValidator("param", idParam),
    async (c) => c.json(await mergeHistory.all(c.req.valid("param").id)),
  )
  .post(
    "/:id/merge",
    requirePermission("manage_posts"),
    vValidator("param", idParam),
    vValidator("json", mergeBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const { targetId, tagIds } = c.req.valid("json");
      if (id === targetId) return c.json({ error: "Pick a different post to merge into." }, 400);
      const source = await findPost.get(id);
      if (!source) return c.json({ error: "Not found" }, 404);
      const target = await findPost.get(targetId);
      if (!target) return c.json({ error: "The post to merge into was not found." }, 404);
      const badTag = tagIds ? await tagProblem(tagIds, target.board_id, id) : null;
      if (badTag) return c.json({ error: badTag }, 400);
      const stale = await optionalStepUpError(c, "merge_posts");
      if (stale) return stale;
      if (!(await mergeKeepsPrivacy(id, targetId))) {
        return c.json(
          {
            error:
              "That post is seen by more people than this one. Limit who can see it first, or pick another post.",
          },
          400,
        );
      }

      const staff = c.get("user")?.staff;
      const result = await mergePosts(
        id,
        targetId,
        staff ? c.req.valid("json").approved : [],
        tagIds,
      );
      if (!result) return c.json({ error: "Post no longer exists" }, 404);
      if (Array.isArray(result)) {
        if (!staff)
          return c.json({ error: "Ask a staff member to review conflicts before merging." }, 403);
        return c.json({ error: "Review each difference before merging.", conflicts: result }, 409);
      }
      await recordAudit(c, "post.merged", `Merged “${source.title}” into “${target.title}”`);
      const origin = publicOrigin(c);
      void emitWebhook("post.merged", {
        sourceId: source.id,
        sourceTitle: source.title,
        targetId: target.id,
        targetTitle: target.title,
        url: `${origin}/post/${target.id}`,
      });
      await runAutoReplies(targetId, origin);
      return c.json({ targetId });
    },
  );
