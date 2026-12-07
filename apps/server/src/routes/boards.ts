import { vValidator } from "@hono/valibot-validator";
import { GUIDELINES_LIMIT } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { type BoardRow, db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";
import { stepUpError } from "../two-factor";

const listBoards = db.query<BoardRow & { guidelines: string }>(
  "SELECT id, slug, name, icon, guidelines FROM boards ORDER BY id",
);
const setGuidelines = db.query<BoardRow & { guidelines: string }>(
  "UPDATE boards SET guidelines = ? WHERE slug = ? RETURNING id, slug, name, icon, guidelines",
);
const insertBoard = db.query<BoardRow>(
  "INSERT INTO boards (slug, name) VALUES (?, ?) RETURNING id, slug, name, icon",
);
const renameBoard = db.query<BoardRow>(
  "UPDATE boards SET name = ? WHERE slug = ? RETURNING id, slug, name, icon",
);
const deleteBoard = db.query<{ id: number }>("DELETE FROM boards WHERE slug = ? RETURNING id");
const findBoard = db.query<BoardRow>("SELECT id, slug, name, icon FROM boards WHERE slug = ?");
const wipePosts = db.query<{ count: number }>(
  `WITH removed AS (DELETE FROM posts WHERE board_id = ? RETURNING id)
   SELECT COUNT(*)::int AS count FROM removed`,
);

const slugify = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const boards = new Hono<AppEnv>()
  .get("/", async (c) => c.json(await listBoards.all()))

  .post(
    "/",
    requirePermission("manage_boards"),
    vValidator(
      "json",
      v.object({ name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(40)) }),
    ),
    async (c) => {
      const { name } = c.req.valid("json");
      const slug = slugify(name);
      if (!slug) return c.json({ error: "Invalid name" }, 400);

      try {
        const board = await insertBoard.get(slug, name);
        if (!board) return c.json({ error: "Could not create board" }, 500);
        return c.json(board, 201);
      } catch {
        return c.json({ error: "A board with that name already exists" }, 409);
      }
    },
  )

  .patch(
    "/:slug",
    requirePermission("manage_boards"),
    vValidator("param", v.object({ slug: v.string() })),
    vValidator(
      "json",
      v.object({ name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(40)) }),
    ),
    async (c) => {
      const { slug } = c.req.valid("param");
      const { name } = c.req.valid("json");
      const board = await renameBoard.get(name, slug);
      if (!board) return c.json({ error: "Board not found" }, 404);
      return c.json(board);
    },
  )

  .put(
    "/:slug/guidelines",
    requirePermission("manage_boards"),
    vValidator("param", v.object({ slug: v.string() })),
    vValidator(
      "json",
      v.object({ guidelines: v.pipe(v.string(), v.trim(), v.maxLength(GUIDELINES_LIMIT)) }),
    ),
    async (c) => {
      const { slug } = c.req.valid("param");
      const { guidelines } = c.req.valid("json");
      const board = await setGuidelines.get(guidelines, slug);
      if (!board) return c.json({ error: "Board not found" }, 404);
      await recordAudit(c, "board.guidelines", `Updated posting guidelines for “${board.name}”`);
      return c.json(board);
    },
  )

  .post(
    "/:slug/wipe",
    requirePermission("manage_boards"),
    vValidator("param", v.object({ slug: v.string() })),
    vValidator("json", v.object({ confirm: v.string() })),
    async (c) => {
      const { slug } = c.req.valid("param");
      const { confirm } = c.req.valid("json");
      const board = await findBoard.get(slug);
      if (!board) return c.json({ error: "Board not found" }, 404);
      if (confirm !== board.slug) {
        return c.json({ error: "Type the board slug to confirm" }, 400);
      }
      const removed = (await wipePosts.get(board.id))?.count ?? 0;
      await recordAudit(c, "board.wiped", `Wiped ${removed} requests from “${board.name}”`);
      return c.json({ ok: true, removed });
    },
  )

  .delete(
    "/:slug",
    requirePermission("manage_boards"),
    vValidator("param", v.object({ slug: v.string() })),
    async (c) => {
      const stale = await stepUpError(c);
      if (stale) return stale;
      const { slug } = c.req.valid("param");
      const board = await deleteBoard.get(slug);
      if (!board) return c.json({ error: "Board not found" }, 404);
      return c.json({ ok: true });
    },
  );
