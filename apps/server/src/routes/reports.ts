import { LIMITS, REPORT_LIMITS, REPORT_REASONS } from "@usercue/shared";
import type { Context } from "hono";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { checkCaptcha } from "../captcha";
import { db } from "../db";
import { type AppEnv, rateLimit, requirePermission, requireTeam } from "../middleware";
import {
  countOpenReports,
  createReport,
  findTarget,
  listOpenReports,
  resolveReports,
} from "../reports";
import { hasPermission } from "../roles";
import { optionalStepUpError } from "../two-factor";
import { vValidator } from "../validator";
import { canViewPost, viewerOf } from "../visibility";
import { guestsAllowed } from "../workspace";
import { findPerson, manageAccounts, protectOwner } from "./settings";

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
  action: v.picklist(["dismiss", "delete", "suspend", "resolve"]),
});

const removePost = db.query("DELETE FROM posts WHERE id = ?");
const removeComment = db.query("DELETE FROM comments WHERE id = ? AND post_id = ?");
const recountComments = db.query(
  "UPDATE posts SET comment_count = (SELECT COUNT(*)::int FROM comments WHERE post_id = ?) WHERE id = ?",
);

const setSuspended = db.query("UPDATE users SET suspended = 1 WHERE id = ?");
const endSessions = db.query("DELETE FROM sessions WHERE user_id = ?");
const guardAccounts = manageAccounts("manage_users");

async function suspendAuthor(
  c: Context<AppEnv>,
  authorId: number | null,
  onSuspended: () => Promise<void>,
): Promise<Response> {
  if (authorId === null) return c.json({ error: "Guests can't be suspended." }, 400);
  let result: Response | undefined;
  const denied = await guardAccounts(c, async () => {
    const person = await findPerson.get(authorId);
    if (!person) {
      result = c.json({ error: "User not found" }, 404);
      return;
    }
    if (c.get("user")?.id === authorId) {
      result = c.json({ error: "You cannot change your own account here." }, 400);
      return;
    }
    const blocked = await protectOwner(c, person, true);
    if (blocked) {
      result = blocked;
      return;
    }
    await setSuspended.run(authorId);
    await endSessions.run(authorId);
    await onSuspended();
    await recordAudit(c, "user.updated", `Updated ${person.name}: suspended`);
    result = c.json({ ok: true });
  });
  return denied ?? result ?? c.json({ error: "Forbidden" }, 403);
}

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
    if (!(await canViewPost(viewerOf(c), body.postId))) return c.json({ error: "Not found" }, 404);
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
    if (result.kind === "own") {
      return c.json({ error: "You can't report your own post or comment." }, 400);
    }
    if (result.kind === "duplicate") return c.json({ error: "You already reported this." }, 409);
    return c.json({ ok: true }, 201);
  })

  .get("/", requireTeam, requirePermission("manage_posts"), async (c) =>
    c.json(await listOpenReports()),
  )

  .get("/count", requireTeam, requirePermission("manage_posts"), async (c) =>
    c.json({ open: await countOpenReports() }),
  )

  .post(
    "/resolve",
    requireTeam,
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
        const stale = await optionalStepUpError(
          c,
          target.commentId ? "delete_comment" : "delete_post",
        );
        if (stale) return stale;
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
      if (action === "suspend") {
        const stale = await optionalStepUpError(c, "suspend_user");
        if (stale) return stale;
        return suspendAuthor(c, found.author_id, async () => {
          await resolveReports(target, "actioned", actor?.id ?? null);
        });
      }
      const status = action === "dismiss" ? "dismissed" : "actioned";
      const changed = await resolveReports(target, status, actor?.id ?? null);
      if (action === "dismiss") {
        await recordAudit(c, "post.report_dismissed", `Dismissed reports on “${found.title}”`);
      }
      return c.json({ ok: true, resolved: changed });
    },
  );
