import { BOARD_VISIBILITIES, BOARD_VISIBILITY_LABELS, GUIDELINES_LIMIT } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { type BoardRow, db } from "../db";
import { followBoard } from "../followers";
import { type AppEnv, rateLimit, requirePermission, requireTeam, requireUser } from "../middleware";
import { tagsOnlyOnBoard } from "../tagBoards";
import { optionalStepUpError, stepUpError } from "../two-factor";
import { vValidator } from "../validator";
import {
  boardRoleMap,
  boardVisibleSql,
  canViewBoard,
  isBoardVisibility,
  knownRoles,
  saveBoardVisibility,
  viewerOf,
  viewerParams,
} from "../visibility";

const listBoards = db.query<
  BoardRow & { guidelines: string; visibility: string; following: boolean }
>(
  `SELECT b.id, b.slug, b.name, b.icon, b.guidelines, b.visibility,
          EXISTS (SELECT 1 FROM board_followers f
                  WHERE f.board_id = b.id AND f.user_id = $viewerId::int) AS following
   FROM boards b
   WHERE ${boardVisibleSql("b")} ORDER BY b.position, b.id`,
);
const setGuidelines = db.query<BoardRow & { guidelines: string }>(
  "UPDATE boards SET guidelines = ? WHERE slug = ? RETURNING id, slug, name, icon, guidelines",
);
const listRoleChoices = db.query<{ id: number; name: string }>(
  "SELECT id, name FROM roles ORDER BY position, id",
);
const insertBoard = db.query<BoardRow>(
  `INSERT INTO boards (slug, name, position)
   VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM boards))
   RETURNING id, slug, name, icon`,
);
const renameBoard = db.query<BoardRow>(
  "UPDATE boards SET name = ? WHERE slug = ? RETURNING id, slug, name, icon",
);
const listBoardIds = db.query<{ id: number }>(
  "SELECT id FROM boards ORDER BY position, id FOR UPDATE",
);
const setBoardPosition = db.query("UPDATE boards SET position = ? WHERE id = ?");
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
  .get("/", async (c) => {
    const viewer = viewerOf(c);
    const rows = await listBoards.all(viewerParams(viewer));
    const roles = viewer.staff ? await boardRoleMap() : null;
    return c.json(
      rows.map((row) => ({
        ...row,
        visibility: isBoardVisibility(row.visibility) ? row.visibility : "roles",
        roleIds: roles?.get(row.id) ?? [],
      })),
    );
  })

  .get("/roles", requireTeam, async (c) => c.json(await listRoleChoices.all()))

  .put(
    "/:slug/visibility",
    requirePermission("manage_boards"),
    vValidator("param", v.object({ slug: v.string() })),
    vValidator(
      "json",
      v.object({
        visibility: v.picklist(BOARD_VISIBILITIES),
        roleIds: v.optional(
          v.pipe(v.array(v.pipe(v.number(), v.integer(), v.minValue(1))), v.maxLength(50)),
          [],
        ),
      }),
    ),
    async (c) => {
      const { slug } = c.req.valid("param");
      const { visibility, roleIds } = c.req.valid("json");
      const ids = [...new Set(roleIds)];
      if (visibility === "roles" && !ids.length) {
        return c.json({ error: "Choose at least one role." }, 400);
      }
      if (visibility === "roles" && !(await knownRoles(ids))) {
        return c.json({ error: "Unknown role." }, 400);
      }
      const board = await findBoard.get(slug);
      if (!board) return c.json({ error: "Board not found" }, 404);
      await db.transaction(() => saveBoardVisibility(board.id, visibility, ids));
      await recordAudit(
        c,
        "board.visibility",
        `Set “${board.name}” to ${BOARD_VISIBILITY_LABELS[visibility].toLowerCase()}`,
      );
      return c.json({ ...board, visibility, roleIds: visibility === "roles" ? ids : [] });
    },
  )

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
      if (!slug) {
        return c.json({ error: "Use at least one letter or number from a to z or 0 to 9." }, 400);
      }

      try {
        const board = await insertBoard.get(slug, name);
        if (!board) return c.json({ error: "Could not create board" }, 500);
        return c.json(board, 201);
      } catch {
        return c.json({ error: "A board with that name already exists" }, 409);
      }
    },
  )

  .put(
    "/order",
    requirePermission("manage_boards"),
    vValidator(
      "json",
      v.object({
        ids: v.pipe(
          v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
          v.minLength(1),
          v.maxLength(500),
        ),
      }),
    ),
    async (c) => {
      const { ids } = c.req.valid("json");
      const visible = new Set(
        (await listBoards.all(viewerParams(viewerOf(c)))).map((board) => board.id),
      );
      const complete =
        ids.length === visible.size &&
        new Set(ids).size === ids.length &&
        ids.every((id) => visible.has(id));
      if (!complete) return c.json({ error: "Send every board in the new order." }, 400);
      await db.transaction(async () => {
        const next = [...ids];
        for (const [position, board] of (await listBoardIds.all()).entries()) {
          const id = visible.has(board.id) ? next.shift() : board.id;
          await setBoardPosition.run(position, id ?? board.id);
        }
      });
      await recordAudit(c, "board.order", "Changed the order of the boards");
      return c.json({ ok: true });
    },
  )

  .put(
    "/:slug/follow",
    requireUser,
    rateLimit(60, 60),
    vValidator("param", v.object({ slug: v.string() })),
    vValidator("json", v.object({ following: v.boolean() })),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const { slug } = c.req.valid("param");
      const { following } = c.req.valid("json");
      const board = (await canViewBoard(viewerOf(c), slug)) ? await findBoard.get(slug) : null;
      if (!board) return c.json({ error: "Board not found" }, 404);
      await followBoard(board.id, user.id, following);
      return c.json({ following });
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
    requirePermission("delete_posts"),
    vValidator("param", v.object({ slug: v.string() })),
    vValidator("json", v.object({ confirm: v.pipe(v.string(), v.maxLength(80)) })),
    async (c) => {
      const { slug } = c.req.valid("param");
      const { confirm } = c.req.valid("json");
      const board = await findBoard.get(slug);
      if (!board) return c.json({ error: "Board not found" }, 404);
      if (confirm !== board.slug) {
        return c.json({ error: "Type the board slug to confirm" }, 400);
      }
      const stale = await optionalStepUpError(c, "delete_post");
      if (stale) return stale;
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
      const tags = await tagsOnlyOnBoard(slug);
      if (tags.length) {
        return c.json(
          {
            error: `Some tags are only used on this board: ${tags.join(", ")}. Change their boards in Settings, Tags first.`,
          },
          400,
        );
      }
      const board = await deleteBoard.get(slug);
      if (!board) return c.json({ error: "Board not found" }, 404);
      return c.json({ ok: true });
    },
  );
