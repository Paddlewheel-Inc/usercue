import { vValidator } from "@hono/valibot-validator";
import { MESSAGE_LIMITS } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import {
  canMessage,
  deleteMessage,
  readMessages,
  sendMessage,
  unreadMessages,
  userMessages,
} from "../messages";
import { type AppEnv, rateLimit, requireUser } from "../middleware";
import { canViewPost, userCanViewPost, viewerOf } from "../visibility";

const recipient = db.query<{ id: number; name: string }>("SELECT id, name FROM users WHERE id = ?");
const findPost = db.query<{ id: number; title: string }>(
  "SELECT id, title FROM posts WHERE id = ?",
);
const idParam = v.object({ id: v.pipe(v.string(), v.regex(/^\d{1,9}$/), v.transform(Number)) });
const id = v.pipe(v.number(), v.integer(), v.minValue(1));
const text = (max: number) =>
  v.pipe(
    v.string(),
    v.transform((value) => value.replaceAll("\0", "").trim()),
    v.maxLength(max),
  );

export const messages = new Hono<AppEnv>()
  .get("/", requireUser, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Sign in first" }, 401);
    const [list, unread] = await Promise.all([userMessages(user.id), unreadMessages(user.id)]);
    return c.json({ messages: list, unread, canSend: canMessage(user) });
  })

  .post("/read", requireUser, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Sign in first" }, 401);
    await readMessages(user.id);
    return c.json({ ok: true });
  })

  .delete("/:id", requireUser, vValidator("param", idParam), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Sign in first" }, 401);
    if (!(await deleteMessage(c.req.valid("param").id, user.id))) {
      return c.json({ error: "Message not found" }, 404);
    }
    return c.json({ ok: true });
  })

  .post(
    "/",
    requireUser,
    rateLimit(30, 60),
    vValidator(
      "json",
      v.object({
        userId: id,
        subject: v.optional(text(MESSAGE_LIMITS.subject), ""),
        body: v.pipe(text(MESSAGE_LIMITS.body), v.minLength(1, "Write a message.")),
        postId: v.optional(v.nullable(id), null),
      }),
    ),
    async (c) => {
      const user = c.get("user");
      if (!user || !canMessage(user)) {
        return c.json({ error: "You don't have permission to message people." }, 403);
      }
      const body = c.req.valid("json");
      if (body.userId === user.id) return c.json({ error: "You can't message yourself." }, 400);
      const to = await recipient.get(body.userId);
      if (!to) return c.json({ error: "Person not found" }, 404);
      const post =
        body.postId && (await canViewPost(viewerOf(c), body.postId))
          ? await findPost.get(body.postId)
          : null;
      if (body.postId && !post) return c.json({ error: "Post not found" }, 404);
      // Only link the post if the recipient can see it, so its title isn't shown to them otherwise.
      const shared = post && (await userCanViewPost(to.id, post.id)) ? post : null;
      const sent = await sendMessage({
        userId: to.id,
        sender: { id: user.id, name: user.name, avatar: user.avatarUrl },
        subject: body.subject,
        body: body.body,
        post: shared,
      });
      await recordAudit(c, "message.sent", `Messaged ${to.name}`);
      return c.json({ id: sent }, 201);
    },
  );
