import { vValidator } from "@hono/valibot-validator";
import { PIN_LIMIT } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";

const idParam = v.object({
  id: v.pipe(
    v.string(),
    v.transform(Number),
    v.integer(),
    v.minValue(1),
    v.maxValue(2_147_483_647),
  ),
});

const lockPost = db.query<{
  id: number;
  board_id: number;
  title: string;
  pinned_at: number | null;
}>("SELECT id, board_id, title, pinned_at FROM posts WHERE id = ? FOR UPDATE");
const lockBoard = db.query("SELECT id FROM boards WHERE id = ? FOR UPDATE");
const countPinned = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM posts WHERE board_id = ? AND pinned_at IS NOT NULL AND id <> ?",
);
const setPinned = db.query(
  "UPDATE posts SET pinned_at = CASE WHEN ?::int = 1 THEN EXTRACT(EPOCH FROM NOW())::BIGINT END WHERE id = ?",
);

type PinResult = "missing" | "full" | "ok";

export const postPins = new Hono<AppEnv>().post(
  "/:id/pin",
  requirePermission("manage_posts"),
  vValidator("param", idParam),
  vValidator("json", v.object({ pinned: v.boolean() })),
  async (c) => {
    const { id } = c.req.valid("param");
    const { pinned } = c.req.valid("json");
    let title = "";
    const result = await db.transaction(async (): Promise<PinResult> => {
      const post = await lockPost.get(id);
      if (!post) return "missing";
      title = post.title;
      if (pinned && post.pinned_at !== null) return "ok";
      if (pinned) {
        await lockBoard.get(post.board_id);
        const pinnedCount = (await countPinned.get(post.board_id, id))?.n ?? 0;
        if (pinnedCount >= PIN_LIMIT) return "full";
      }
      await setPinned.run(pinned ? 1 : 0, id);
      return "ok";
    });
    if (result === "missing") return c.json({ error: "Not found" }, 404);
    if (result === "full") {
      return c.json({ error: `You can pin up to ${PIN_LIMIT} posts on a board.` }, 400);
    }
    await recordAudit(
      c,
      pinned ? "post.pinned" : "post.unpinned",
      `${pinned ? "Pinned" : "Unpinned"} “${title}”`,
    );
    return c.json({ ok: true, pinned });
  },
);
