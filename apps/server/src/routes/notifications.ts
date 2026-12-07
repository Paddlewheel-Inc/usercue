import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { db } from "../db";
import { type AppEnv, rateLimit, requireUser } from "../middleware";
import { postIdVisibleSql, viewerOf, viewerParams } from "../visibility";

interface NotificationRow {
  id: number;
  kind: string;
  actor_name: string;
  actor_avatar: string;
  role_name: string;
  title: string;
  excerpt: string;
  path: string;
  read_at: number | null;
  created_at: number;
}

const linkedPost = String.raw`(regexp_match(path, '^/post/([0-9]{1,9})(\D|\Z)'))[1]::int`;
const visibleSql = `(${linkedPost} IS NULL
  OR NOT EXISTS (SELECT 1 FROM posts lp WHERE lp.id = ${linkedPost})
  OR ${postIdVisibleSql(linkedPost)})`;

const listNotifications = db.query<NotificationRow>(
  `SELECT id, kind, actor_name, actor_avatar, role_name, title, excerpt, path, read_at, created_at
   FROM notifications
   WHERE user_id = $user AND ${visibleSql}
   ORDER BY created_at DESC, id DESC
   LIMIT 30`,
);
const countUnread = db.query<{ n: number }>(
  `SELECT COUNT(*)::int AS n FROM notifications
   WHERE user_id = $user AND read_at IS NULL AND ${visibleSql}`,
);
const markOne = db.query(
  `UPDATE notifications
   SET read_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ? AND user_id = ? AND read_at IS NULL`,
);
const markAll = db.query(
  `UPDATE notifications
   SET read_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE user_id = ? AND read_at IS NULL`,
);

const KINDS = [
  "role",
  "shipped",
  "task",
  "status",
  "comment",
  "report",
  "testing",
  "approval",
] as const;

function notificationKind(kind: string) {
  return KINDS.find((known) => known === kind) ?? "mention";
}

const idParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});

export const notifications = new Hono<AppEnv>()
  .use(requireUser)

  .get("/", rateLimit(120, 60), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    const params = { user: user.id, ...viewerParams(viewerOf(c)) };
    const rows = await listNotifications.all(params);
    const unread = (await countUnread.get(params))?.n ?? 0;
    return c.json({
      unread,
      items: rows.map((row) => ({
        id: row.id,
        kind: notificationKind(row.kind),
        actorName: row.actor_name,
        actorAvatar: row.actor_avatar || null,
        roleName: row.role_name || null,
        title: row.title,
        excerpt: row.excerpt,
        path: row.path,
        read: row.read_at !== null,
        createdAt: row.created_at,
      })),
    });
  })

  .post("/read", rateLimit(60, 60), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    await markAll.run(user.id);
    return c.json({ ok: true });
  })

  .post("/:id/read", rateLimit(120, 60), vValidator("param", idParam), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    await markOne.run(c.req.valid("param").id, user.id);
    return c.json({ ok: true });
  });
