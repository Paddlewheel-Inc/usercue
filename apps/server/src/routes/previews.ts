import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { followAudienceSql } from "../followers";
import type { GithubLinkRow } from "../github";
import { type AppEnv, rateLimit, requirePermission } from "../middleware";
import { publicOrigin } from "../oauth";
import {
  cleanPreviewUrl,
  INVITE_COOLDOWN_SECONDS,
  inAudience,
  inviteTesters,
  latestInvite,
  PREVIEW_LIMITS,
  PREVIEWS_PER_POST,
  type PreviewRow,
  type Viewer,
  visiblePreviews,
} from "../previews";
import { buildProgress } from "../progress";
import { hasPermission } from "../roles";
import { vValidator } from "../validator";
import { listIssueLinks } from "./issues";

const idNumber = v.pipe(
  v.string(),
  v.transform(Number),
  v.integer(),
  v.minValue(1),
  v.maxValue(2_147_483_647),
);
const idParam = v.object({ id: idNumber });
const previewParam = v.object({ id: idNumber, previewId: idNumber });
const label = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(PREVIEW_LIMITS.label));
const url = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(PREVIEW_LIMITS.url));

const columns = "id, post_id, label, url, public, created_at";
const listPreviews = db.query<PreviewRow>(
  `SELECT ${columns} FROM post_previews WHERE post_id = ? ORDER BY created_at, id`,
);
const countPreviews = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM post_previews WHERE post_id = ?",
);
const insertPreview = db.query<PreviewRow>(
  `INSERT INTO post_previews (post_id, label, url, public, created_by) VALUES (?, ?, ?, ?, ?)
   RETURNING ${columns}`,
);
const updatePreview = db.query<PreviewRow>(
  `UPDATE post_previews
   SET label = COALESCE($label, label), url = COALESCE($url, url),
       public = COALESCE($public::int, public)
   WHERE id = $id AND post_id = $post
   RETURNING ${columns}`,
);
const deletePreview = db.query<PreviewRow>(
  `DELETE FROM post_previews WHERE id = ? AND post_id = ? RETURNING ${columns}`,
);
const postExists = db.query<{ id: number }>("SELECT id FROM posts WHERE id = ?");
const listLinks = db.query<GithubLinkRow>(
  `SELECT id, post_id, kind, owner, repo, ref, url, public, title, state, fetched_at, fetch_error,
     created_at, state_changed_at
   FROM post_github_links WHERE post_id = ? ORDER BY created_at, id`,
);
const audienceSize = db.query<{ n: number }>(
  `SELECT COUNT(*)::int AS n FROM users u WHERE ${followAudienceSql("$post::int")}`,
);

const serialize = (row: PreviewRow) => ({
  id: row.id,
  label: row.label,
  url: row.url,
  public: row.public === 1,
  createdAt: Number(row.created_at),
});

export const previews = new Hono<AppEnv>()
  .get("/:id/previews", vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    if (!(await postExists.get(id))) return c.json({ error: "Not found" }, 404);
    const user = c.get("user");
    const viewer: Viewer = {
      staff: Boolean(user?.staff) && hasPermission(user?.permissions, "view_previews"),
      userId: user?.id ?? null,
      visitorId: c.get("visitorId"),
    };
    const triage = hasPermission(user?.permissions, "manage_posts");
    const rows = await listPreviews.all(id);
    const audience = rows.some((row) => row.public !== 1) ? await inAudience(id, viewer) : false;
    return c.json({
      previews: visiblePreviews(rows, viewer.staff, audience).map(serialize),
      invite: triage
        ? {
            last: await latestInvite(id),
            audience: (await audienceSize.get({ post: id }))?.n ?? 0,
            cooldown: INVITE_COOLDOWN_SECONDS,
          }
        : null,
    });
  })

  .post(
    "/:id/previews",
    requirePermission("manage_posts"),
    requirePermission("view_previews"),
    vValidator("param", idParam),
    vValidator("json", v.object({ label, url, public: v.optional(v.boolean(), false) })),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      if (!(await postExists.get(id))) return c.json({ error: "Not found" }, 404);
      const clean = cleanPreviewUrl(body.url);
      if (!clean) return c.json({ error: "Use a link that starts with http:// or https://." }, 400);
      if (((await countPreviews.get(id))?.n ?? 0) >= PREVIEWS_PER_POST) {
        return c.json({ error: `A suggestion can have up to ${PREVIEWS_PER_POST} previews.` }, 400);
      }
      const row = await insertPreview.get(
        id,
        body.label,
        clean,
        body.public ? 1 : 0,
        c.get("user")?.id ?? null,
      );
      if (!row) return c.json({ error: "Could not save the preview" }, 500);
      await recordAudit(c, "post.preview_added", `Added preview “${row.label}” to post #${id}`);
      return c.json(serialize(row), 201);
    },
  )

  .patch(
    "/:id/previews/:previewId",
    requirePermission("manage_posts"),
    requirePermission("view_previews"),
    vValidator("param", previewParam),
    vValidator(
      "json",
      v.object({
        label: v.optional(label),
        url: v.optional(url),
        public: v.optional(v.boolean()),
      }),
    ),
    async (c) => {
      const { id, previewId } = c.req.valid("param");
      const body = c.req.valid("json");
      const clean = body.url === undefined ? null : cleanPreviewUrl(body.url);
      if (body.url !== undefined && !clean) {
        return c.json({ error: "Use a link that starts with http:// or https://." }, 400);
      }
      const row = await updatePreview.get({
        id: previewId,
        post: id,
        label: body.label ?? null,
        url: clean,
        public: body.public === undefined ? null : body.public ? 1 : 0,
      });
      if (!row) return c.json({ error: "Not found" }, 404);
      return c.json(serialize(row));
    },
  )

  .delete(
    "/:id/previews/:previewId",
    requirePermission("manage_posts"),
    requirePermission("view_previews"),
    vValidator("param", previewParam),
    async (c) => {
      const { id, previewId } = c.req.valid("param");
      const row = await deletePreview.get(previewId, id);
      if (!row) return c.json({ error: "Not found" }, 404);
      await recordAudit(
        c,
        "post.preview_removed",
        `Removed preview “${row.label}” from post #${id}`,
      );
      return c.json({ ok: true as const });
    },
  )

  .post(
    "/:id/previews/invite",
    requirePermission("manage_posts"),
    requirePermission("view_previews"),
    rateLimit(10, 60),
    vValidator("param", idParam),
    async (c) => {
      const { id } = c.req.valid("param");
      const user = c.get("user");
      const result = await inviteTesters({
        postId: id,
        actor: { id: user?.id ?? null, name: user?.name ?? "The team", avatar: user?.avatarUrl },
        requestOrigin: publicOrigin(c),
        previews: await listPreviews.all(id),
      });
      if (result.kind === "missing") return c.json({ error: "Not found" }, 404);
      if (result.kind === "no_previews") {
        return c.json({ error: "Add a preview link before inviting people to test." }, 400);
      }
      if (result.kind === "off") {
        return c.json(
          { error: "Voter notifications are turned off in Settings, Notifications." },
          400,
        );
      }
      if (result.kind === "cooldown") {
        c.header("Retry-After", String(result.retryAfter));
        return c.json({ error: "You invited testers recently. Try again in a little while." }, 429);
      }
      await recordAudit(
        c,
        "post.testers_invited",
        `Invited ${result.notified} ${result.notified === 1 ? "person" : "people"} to test post #${id}`,
      );
      return c.json({ ok: true as const, notified: result.notified, emailed: result.emailed });
    },
  )

  .get("/:id/progress", vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const user = c.get("user");
    const viewer: Viewer = {
      staff: Boolean(user?.staff) && hasPermission(user?.permissions, "view_previews"),
      userId: user?.id ?? null,
      visitorId: c.get("visitorId"),
    };
    const rows = await listPreviews.all(id);
    const audience = rows.some((row) => row.public !== 1) ? await inAudience(id, viewer) : false;
    const links = await listLinks.all(id);
    const development = hasPermission(user?.permissions, "view_development");
    const issues = await listIssueLinks.all(id);
    const items = await buildProgress({
      postId: id,
      staff: Boolean(user?.staff),
      triage: hasPermission(user?.permissions, "manage_posts"),
      links: development ? links : links.filter((link) => link.public === 1),
      issues: development ? issues : issues.filter((link) => link.public === 1),
      previews: visiblePreviews(rows, viewer.staff, audience),
    });
    if (!items) return c.json({ error: "Not found" }, 404);
    return c.json({ items });
  });
