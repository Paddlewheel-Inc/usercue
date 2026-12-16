import {
  FIELD_LIMITS,
  IMPORT_LIMITS,
  LIMITS,
  WEBHOOK_EVENT_IDS,
  WEBHOOK_LIMITS,
} from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { AUDIT_KIND_IDS, listAudit, recordAudit } from "../audit";
import { db } from "../db";
import { importPosts, LegacyImportError } from "../importer";
import { type AppEnv, requirePermission } from "../middleware";
import { publicOrigin } from "../oauth";
import { vValidator } from "../validator";
import {
  countWebhooks,
  createWebhook,
  deleteWebhook,
  listWebhooks,
  parseWebhookUrl,
  pingWebhook,
  serializeWebhook,
  updateWebhook,
} from "../webhooks";

const MAX_AUDIT_PAGE = 100;
const boardExists = db.query<{ id: number }>("SELECT id FROM boards WHERE slug = ?");
const MAX_ROW_VOTES = IMPORT_LIMITS.votes;

const positiveInt = v.pipe(v.number(), v.integer(), v.minValue(1));
const idParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});
const queryNumber = (min: number, max: number) =>
  v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(min), v.maxValue(max));

const webhookName = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(WEBHOOK_LIMITS.name));
const webhookEvents = v.pipe(
  v.array(v.picklist(WEBHOOK_EVENT_IDS)),
  v.minLength(1),
  v.transform((events) => [...new Set(events)]),
);
const webhookUrl = v.pipe(v.string(), v.trim(), v.maxLength(WEBHOOK_LIMITS.url));

const postRow = v.object({
  title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(1000)),
  body: v.pipe(v.string(), v.maxLength(LIMITS.body * 4)),
  status: v.pipe(v.string(), v.maxLength(80)),
  board: v.pipe(v.string(), v.maxLength(80)),
  authorName: v.pipe(v.string(), v.maxLength(120)),
  authorEmail: v.pipe(v.string(), v.maxLength(200)),
  votes: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(MAX_ROW_VOTES)),
  createdAt: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(4_102_444_800))),
  tags: v.pipe(v.array(v.pipe(v.string(), v.maxLength(80))), v.maxLength(20)),
  fields: v.optional(
    v.pipe(
      v.record(
        v.pipe(v.string(), v.regex(/^\d{1,10}$/)),
        v.pipe(v.string(), v.maxLength(FIELD_LIMITS.longText + 100)),
      ),
      v.check((value) => Object.keys(value).length <= FIELD_LIMITS.count, "Too many fields"),
    ),
  ),
});

export const integrations = new Hono<AppEnv>()
  .use(requirePermission("manage_settings"))

  .get("/webhooks", async (c) => {
    return c.json((await listWebhooks()).map(serializeWebhook));
  })

  .post(
    "/webhooks",
    vValidator("json", v.object({ name: webhookName, url: webhookUrl, events: webhookEvents })),
    async (c) => {
      const input = c.req.valid("json");
      const url = parseWebhookUrl(input.url);
      if (!url) return c.json({ error: "Enter a valid http or https URL." }, 400);
      if ((await countWebhooks()) >= WEBHOOK_LIMITS.perWorkspace) {
        return c.json({ error: `You can add up to ${WEBHOOK_LIMITS.perWorkspace} webhooks.` }, 400);
      }
      const created = await createWebhook(input, url);
      if (!created) return c.json({ error: "Could not save that webhook." }, 500);
      await recordAudit(c, "webhook.created", `Added webhook “${input.name}”`);
      return c.json({ ...serializeWebhook(created.row), secret: created.secret }, 201);
    },
  )

  .patch(
    "/webhooks/:id",
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        name: v.optional(webhookName),
        url: v.optional(webhookUrl),
        events: v.optional(webhookEvents),
        enabled: v.optional(v.boolean()),
      }),
    ),
    async (c) => {
      const patch = c.req.valid("json");
      const url = patch.url === undefined ? undefined : parseWebhookUrl(patch.url);
      if (url === null) return c.json({ error: "Enter a valid http or https URL." }, 400);
      const row = await updateWebhook(c.req.valid("param").id, { ...patch, url });
      if (!row) return c.json({ error: "Not found" }, 404);
      await recordAudit(c, "webhook.updated", `Updated webhook “${row.name}”`);
      return c.json(serializeWebhook(row));
    },
  )

  .delete("/webhooks/:id", vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const webhook = (await listWebhooks()).find((row) => row.id === id);
    if (!webhook || !(await deleteWebhook(id))) return c.json({ error: "Not found" }, 404);
    await recordAudit(c, "webhook.deleted", `Removed webhook “${webhook.name}”`);
    return c.json({ ok: true });
  })

  .post("/webhooks/:id/test", vValidator("param", idParam), async (c) => {
    const result = await pingWebhook(c.req.valid("param").id);
    if (!result) return c.json({ error: "Not found" }, 404);
    return c.json({
      ok: result.error === "",
      status: result.status || null,
      message: result.error,
    });
  })

  .post(
    "/import/posts",
    vValidator(
      "json",
      v.object({
        confirmLegacy: v.optional(v.boolean()),
        importId: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(100))),
        offset: v.optional(
          v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(2147480000)),
          0,
        ),
        rows: v.pipe(v.array(postRow), v.minLength(1), v.maxLength(IMPORT_LIMITS.batch)),
        board: v.optional(v.pipe(v.string(), v.maxLength(80))),
      }),
    ),
    async (c) => {
      const { rows, importId, offset, board, confirmLegacy } = c.req.valid("json");
      const votes = rows.reduce((sum, row) => sum + row.votes, 0);
      if (votes > IMPORT_LIMITS.votes) {
        return c.json({ error: "That batch has too many votes. Send fewer rows at a time." }, 400);
      }
      if (board && !(await boardExists.get(board))) {
        return c.json({ error: "Board not found" }, 404);
      }
      try {
        return c.json(
          await importPosts(rows, importId, offset, {
            board,
            confirmLegacy,
            origin: publicOrigin(c),
          }),
        );
      } catch (error) {
        if (error instanceof LegacyImportError)
          return c.json({ error: error.message, code: "legacy_import" }, 409);
        throw error;
      }
    },
  )

  .post("/import/done", vValidator("json", v.object({ count: positiveInt })), async (c) => {
    const { count } = c.req.valid("json");
    await recordAudit(c, "import.posts", `Imported ${count} posts`);
    return c.json({ ok: true });
  })

  .get(
    "/audit",
    vValidator(
      "query",
      v.object({
        before: v.optional(queryNumber(1, Number.MAX_SAFE_INTEGER)),
        limit: v.optional(queryNumber(1, MAX_AUDIT_PAGE), "50"),
        kind: v.optional(v.picklist(AUDIT_KIND_IDS)),
      }),
    ),
    async (c) => {
      const { before, limit, kind } = c.req.valid("query");
      return c.json(await listAudit(before ?? null, limit, kind ?? null));
    },
  );
