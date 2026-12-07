import { vValidator } from "@hono/valibot-validator";
import { LIMITS, REPORT_LIMITS, REPORT_REASONS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { checkCaptcha } from "../captcha";
import { db } from "../db";
import { type AppEnv, rateLimit, requirePermission } from "../middleware";
import {
  countOpenReports,
  createReport,
  findTarget,
  listOpenReports,
  resolveReports,
} from "../reports";
import { hasPermission } from "../roles";
import { guestsAllowed } from "../workspace";

const id = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(2_147_483_647));

const createBody = v.object({
  postId: id,
  commentId: v.optional(v.nullable(id)),
  reason: v.picklist(REPORT_REASONS),
  details: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(REPORT_LIMITS.details)), ""),
  name: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(LIMITS.name))),
  captchaToken: v.optional(v.pipe(v.string(), v.maxLength(2000))),
});

const resolveBody = v.object({
  postId: id,
  commentId: v.optional(v.nullable(id)),
  action: v.picklist(["dismiss", "delete", "resolve"]),
});

const removePost = db.query("DELETE FROM posts WHERE id = ?");
const removeComment = db.query("DELETE FROM comments WHERE id = ? AND post_id = ?");
const recountComments = db.query(
  "UPDATE posts SET comment_count = (SELECT COUNT(*)::int FROM comments WHERE post_id = ?) WHERE id = ?",
);

export const reports = new Hono<AppEnv>()
  .post("/", rateLimit(10, 60), vValidator("json", createBody), async (c) => {
    const body = c.req.valid("json");
    const captchaFailure = await checkCaptcha(c, "comments", body.captchaToken);
    if (captchaFailure) return captchaFailure;
    const user = c.get("user");
    const identity = c.get("identity");
    if (user?.suspended) return c.json({ error: "Your account has been suspended." }, 403);
    if (!user && !identity && !(await guestsAllowed())) {
      return c.json({ error: "Sign in to report" }, 403);
    }
    const result = await createReport({
      postId: body.postId,
      commentId: body.commentId ?? null,
      reporterKey: user ? `user:${user.id}` : `visitor:${c.get("visitorId")}`,
      reporterId: user?.id ?? null,
      reporterName: user?.name ?? identity?.name ?? body.name ?? "",
      reason: body.reason,
      details: body.details,
    });
    if (result.kind === "missing") return c.json({ error: "Not found" }, 404);
    if (result.kind === "own") return c.json({ error: "You can't report your own post." }, 400);
    if (result.kind === "duplicate") return c.json({ error: "You already reported this." }, 409);
    return c.json({ ok: true }, 201);
  })

  .get("/", requirePermission("manage_posts"), async (c) => c.json(await listOpenReports()))

  .get("/count", requirePermission("manage_posts"), async (c) =>
    c.json({ open: await countOpenReports() }),
  )

  .post(
    "/resolve",
    requirePermission("manage_posts"),
    vValidator("json", resolveBody),
    async (c) => {
      const { postId, commentId, action } = c.req.valid("json");
      const target = { postId, commentId: commentId ?? null };
      const found = await findTarget(target);
      if (!found) return c.json({ error: "Not found" }, 404);
      const actor = c.get("user");
      if (action === "delete") {
        if (!actor || !hasPermission(actor.permissions, "delete_posts"))
          return c.json({ error: "Forbidden" }, 403);
        await resolveReports(target, "actioned", actor?.id ?? null);
        if (target.commentId) {
          await db.transaction(async () => {
            await removeComment.run(target.commentId, postId);
            await recountComments.run(postId, postId);
          });
          await recordAudit(
            c,
            "post.comment_deleted",
            `Deleted a reported comment on “${found.title}”`,
          );
        } else {
          await removePost.run(postId);
          await recordAudit(c, "post.deleted", `Deleted reported post “${found.title}”`);
        }
        return c.json({ ok: true });
      }
      const status = action === "dismiss" ? "dismissed" : "actioned";
      const changed = await resolveReports(target, status, actor?.id ?? null);
      if (action === "dismiss") {
        await recordAudit(c, "post.report_dismissed", `Dismissed reports on “${found.title}”`);
      }
      return c.json({ ok: true, resolved: changed });
    },
  );
