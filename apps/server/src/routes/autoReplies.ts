import { isEmptyHtml, LIMITS, sanitizeHtml } from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";
import { hasPermission, parsePermissions, userPermissionsSql } from "../roles";
import { vValidator } from "../validator";
import { avatarUrl, botName, nameError } from "./bots";

interface ReplyRow {
  id: number;
  tag_id: number;
  tag_name: string;
  tag_color: string;
  author_id: number | null;
  author_name: string;
  author_avatar: string | null;
  body: string;
  enabled: number;
  include_imported: number;
  sent: number;
  created_at: number;
}

const listReplies = db.query<ReplyRow>(
  `SELECT r.id, r.tag_id, t.name AS tag_name, t.color AS tag_color, r.author_id,
          COALESCE(u.name, r.persona_name) AS author_name,
          COALESCE(u.avatar_url, r.persona_avatar) AS author_avatar,
          r.body, r.enabled, r.include_imported, r.created_at,
          (SELECT COUNT(*)::int FROM auto_reply_posts ap WHERE ap.reply_id = r.id) AS sent
   FROM auto_replies r
   JOIN tags t ON t.id = r.tag_id
   LEFT JOIN users u ON u.id = r.author_id
   ORDER BY lower(t.name), r.id`,
);
const listStaff = db.query<{
  id: number;
  name: string;
  avatar_url: string | null;
  permissions: string | null;
}>(
  `SELECT u.id, u.name, u.avatar_url, ${userPermissionsSql("u.id")} AS permissions
   FROM users u WHERE u.suspended = 0 AND u.kind = 'person' ORDER BY lower(u.name), u.id`,
);
const findTag = db.query<{ id: number; name: string }>("SELECT id, name FROM tags WHERE id = ?");
const findReply = db.query<{
  id: number;
  tag_id: number;
  author_id: number | null;
  persona_name: string;
  persona_avatar: string;
  body: string;
  enabled: number;
  include_imported: number;
}>(
  `SELECT id, tag_id, author_id, persona_name, persona_avatar, body, enabled, include_imported
   FROM auto_replies WHERE id = ?`,
);
const insertReply = db.query<{ id: number }>(
  `INSERT INTO auto_replies (tag_id, author_id, persona_name, persona_avatar, body, enabled, include_imported)
   VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
);
const updateReply = db.query(
  `UPDATE auto_replies SET tag_id = ?, author_id = ?, persona_name = ?, persona_avatar = ?, body = ?, enabled = ?,
       include_imported = ?
   WHERE id = ?`,
);
const deleteReply = db.query("DELETE FROM auto_replies WHERE id = ?");

const idParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});
const positiveId = v.pipe(v.number(), v.integer(), v.minValue(1));
const replyBody = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(LIMITS.comment));

const persona = v.object({ name: botName, avatarUrl: v.optional(avatarUrl, "") });
type Persona = v.InferOutput<typeof persona>;

const canManage = requirePermission("manage_settings");

async function staffAccounts() {
  return (await listStaff.all())
    .filter((row) => hasPermission(parsePermissions(row.permissions), "dashboard"))
    .map((row) => ({ id: row.id, name: row.name, avatarUrl: row.avatar_url || null }));
}

const serialize = (row: ReplyRow) => ({
  id: row.id,
  tag: { id: row.tag_id, name: row.tag_name, color: row.tag_color },
  author: { id: row.author_id, name: row.author_name, avatarUrl: row.author_avatar || null },
  body: row.body,
  enabled: row.enabled === 1,
  includeImported: row.include_imported === 1,
  sent: row.sent,
  createdAt: row.created_at,
});

async function payload() {
  return {
    replies: (await listReplies.all()).map(serialize),
    authors: await staffAccounts(),
  };
}

async function validate(input: {
  tagId: number;
  authorId: number | null;
  persona: Persona | null;
  body: string;
}) {
  const tag = await findTag.get(input.tagId);
  if (!tag) return { error: "Unknown tag." } as const;
  if (input.persona) {
    const problem = await nameError(input.persona.name, null);
    if (problem) return { error: problem } as const;
  } else if (!(await staffAccounts()).some((person) => person.id === input.authorId)) {
    return { error: "Pick an active staff account to post as." } as const;
  }
  const body = sanitizeHtml(input.body);
  if (isEmptyHtml(body)) return { error: "Write the reply first." } as const;
  return { tag, body } as const;
}

export const autoReplies = new Hono<AppEnv>()
  .use(canManage)

  .get("/", async (c) => c.json(await payload()))

  .post(
    "/",
    vValidator(
      "json",
      v.object({
        tagId: positiveId,
        authorId: v.optional(positiveId),
        persona: v.optional(persona),
        body: replyBody,
        enabled: v.optional(v.boolean(), true),
        includeImported: v.optional(v.boolean(), false),
      }),
    ),
    async (c) => {
      const input = c.req.valid("json");
      const checked = await validate({
        ...input,
        authorId: input.authorId ?? null,
        persona: input.persona ?? null,
      });
      if ("error" in checked) return c.json({ error: checked.error }, 400);
      await insertReply.get(
        input.tagId,
        input.persona ? null : (input.authorId ?? null),
        input.persona?.name ?? "",
        input.persona?.avatarUrl ?? "",
        checked.body,
        input.enabled ? 1 : 0,
        input.includeImported ? 1 : 0,
      );
      await recordAudit(c, "auto_reply.created", `Added an auto-reply for “${checked.tag.name}”`);
      return c.json(await payload(), 201);
    },
  )

  .patch(
    "/:id",
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        tagId: v.optional(positiveId),
        authorId: v.optional(positiveId),
        persona: v.optional(persona),
        body: v.optional(replyBody),
        enabled: v.optional(v.boolean()),
        includeImported: v.optional(v.boolean()),
      }),
    ),
    async (c) => {
      const { id } = c.req.valid("param");
      const patch = c.req.valid("json");
      const current = await findReply.get(id);
      if (!current) return c.json({ error: "Not found" }, 404);
      const saved = current.persona_name
        ? { name: current.persona_name, avatarUrl: current.persona_avatar }
        : null;
      const nextPersona = patch.persona ?? (patch.authorId ? null : saved);
      const authorId = nextPersona ? null : (patch.authorId ?? current.author_id);
      const checked = await validate({
        tagId: patch.tagId ?? current.tag_id,
        authorId,
        persona: nextPersona,
        body: patch.body ?? current.body,
      });
      if ("error" in checked) return c.json({ error: checked.error }, 400);
      const enabled = patch.enabled ?? current.enabled === 1;
      const includeImported = patch.includeImported ?? current.include_imported === 1;
      await updateReply.run(
        patch.tagId ?? current.tag_id,
        authorId,
        nextPersona?.name ?? "",
        nextPersona?.avatarUrl ?? "",
        checked.body,
        enabled ? 1 : 0,
        includeImported ? 1 : 0,
        id,
      );
      await recordAudit(
        c,
        "auto_reply.updated",
        `Changed the auto-reply for “${checked.tag.name}”`,
      );
      return c.json(await payload());
    },
  )

  .delete("/:id", vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    if (!(await findReply.get(id))) return c.json({ error: "Not found" }, 404);
    await deleteReply.run(id);
    await recordAudit(c, "auto_reply.deleted", "Removed an auto-reply");
    return c.json(await payload());
  });
