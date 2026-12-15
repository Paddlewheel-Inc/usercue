import { WARNING_LIMITS } from "@usercue/shared";
import { type Context, Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { sendMessage } from "../messages";
import { type AppEnv, rateLimit, requirePermission } from "../middleware";
import { vValidator } from "../validator";
import { canViewPost, userCanViewPost, viewerOf } from "../visibility";
import { addWarning, deleteWarning, sendWarningEmail, warningsOf } from "../warnings";
import { findPerson, manageAccounts, protectOwner } from "./settings";

const findPost = db.query<{ id: number; title: string }>(
  "SELECT id, title FROM posts WHERE id = ?",
);
const digits = v.pipe(v.string(), v.regex(/^\d{1,9}$/), v.transform(Number));
const userParam = v.object({ id: digits });
const warningParam = v.object({ id: digits, warningId: digits });

async function warnablePerson(c: Context<AppEnv>, id: number) {
  const person = await findPerson.get(id);
  if (!person) return { denied: c.json({ error: "User not found" }, 404) };
  if (person.kind === "bot") return { denied: c.json({ error: "Bots can't be warned." }, 400) };
  if (c.get("user")?.id === id) {
    return {
      denied: c.json({ error: "You can't warn yourself or remove your own warnings." }, 400),
    };
  }
  const denied = await protectOwner(c, person, false);
  if (denied) return { denied };
  return { person };
}

export const warnings = new Hono<AppEnv>()
  .get(
    "/users/:id/warnings",
    requirePermission("warn_users"),
    vValidator("param", userParam),
    async (c) => {
      const { id } = c.req.valid("param");
      if (!(await findPerson.get(id))) return c.json({ error: "User not found" }, 404);
      return c.json({ warnings: await warningsOf(id, viewerOf(c)) });
    },
  )

  .post(
    "/users/:id/warnings",
    requirePermission("warn_users"),
    rateLimit(30, 60),
    vValidator("param", userParam),
    vValidator(
      "json",
      v.object({
        reason: v.pipe(
          v.string(),
          v.transform((value) => value.replaceAll("\0", "").trim()),
          v.minLength(1, "Write the reason for the warning."),
          v.maxLength(WARNING_LIMITS.reason),
        ),
        postId: v.optional(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1))), null),
      }),
    ),
    manageAccounts("warn_users"),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      const found = await warnablePerson(c, id);
      if (found.denied) return found.denied;
      const { person } = found;
      const post =
        body.postId && (await canViewPost(viewerOf(c), body.postId))
          ? ((await findPost.get(body.postId)) ?? null)
          : null;
      if (body.postId && !post) return c.json({ error: "Post not found" }, 404);
      const actor = c.get("user");
      const author = { id: actor?.id ?? null, name: actor?.name ?? "The team" };
      const warning = await addWarning({ userId: id, author, reason: body.reason, post });
      const shared = post && (await userCanViewPost(id, post.id)) ? post : null;
      await sendMessage({
        userId: id,
        sender: { ...author, avatar: actor?.avatarUrl },
        kind: "warning",
        subject: shared
          ? `You received a warning about “${shared.title.slice(0, 80)}”`
          : "You received a warning",
        body: body.reason,
        post: shared,
      });
      await recordAudit(
        c,
        "user.warned",
        post ? `Warned ${person.name} about “${post.title}”` : `Warned ${person.name}`,
      );
      db.detached(() => {
        void sendWarningEmail(c, person.email, body.reason)
          .then((result) => {
            if (result.error) console.error("Could not send the warning email:", result.error);
          })
          .catch((error: unknown) => console.error("Could not send the warning email:", error));
      });
      return c.json({ id: warning?.id ?? null }, 201);
    },
  )

  .delete(
    "/users/:id/warnings/:warningId",
    requirePermission("warn_users"),
    vValidator("param", warningParam),
    manageAccounts("warn_users"),
    async (c) => {
      const { id, warningId } = c.req.valid("param");
      const found = await warnablePerson(c, id);
      if (found.denied) return found.denied;
      if (!(await deleteWarning(warningId, id))) {
        return c.json({ error: "Warning not found" }, 404);
      }
      await recordAudit(c, "user.warning_removed", `Removed a warning from ${found.person.name}`);
      return c.json({ ok: true });
    },
  );
