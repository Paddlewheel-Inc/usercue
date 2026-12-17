import {
  PM_CREATE_MODES,
  PM_PROVIDER_LABELS,
  PM_PROVIDERS,
  type PmProvider,
} from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, rateLimit, requirePermission } from "../middleware";
import { publicOrigin } from "../oauth";
import { cardFor, createCard, PmError, pmConnection, pmOptions, unlinkCard } from "../pm";
import { encryptSecret, hashSecret } from "../secret";
import { vValidator } from "../validator";

const short = (max: number) => v.optional(v.pipe(v.string(), v.trim(), v.maxLength(max)));
const configSchema = v.object({
  teamId: short(100),
  site: v.optional(
    v.union([v.literal(""), v.pipe(v.string(), v.trim(), v.regex(/^https:\/\/[^/\s]+\/?$/))]),
  ),
  email: short(200),
  projectKey: v.optional(
    v.union([v.literal(""), v.pipe(v.string(), v.regex(/^[A-Z][A-Z0-9_]{0,49}$/))]),
  ),
  issueType: short(100),
  listId: v.optional(
    v.union([v.literal(""), v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{1,40}$/))]),
  ),
  apiKey: short(200),
  boardId: v.optional(
    v.union([v.literal(""), v.pipe(v.string(), v.regex(/^[A-Za-z0-9]{1,40}$/))]),
  ),
});
const stateName = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100));
const idParam = v.object({ id: v.pipe(v.string(), v.regex(/^\d{1,9}$/), v.transform(Number)) });

const upsert = db.query(
  `INSERT INTO pm_connection (id, provider, enabled, secret_cipher, secret_hash, config, create_mode, create_statuses, status_map)
   VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT (id) DO UPDATE SET provider = EXCLUDED.provider, enabled = EXCLUDED.enabled,
     secret_cipher = EXCLUDED.secret_cipher, secret_hash = EXCLUDED.secret_hash,
     config = EXCLUDED.config, create_mode = EXCLUDED.create_mode,
     create_statuses = EXCLUDED.create_statuses, status_map = EXCLUDED.status_map,
     last_error = '', last_error_at = NULL`,
);
const readSecret = db.query<{ provider: string; secret_cipher: string; secret_hash: string }>(
  "SELECT provider, secret_cipher, secret_hash FROM pm_connection WHERE id = 1",
);
const removeConnection = db.query("DELETE FROM pm_connection WHERE id = 1");

async function snapshot() {
  const connection = await pmConnection();
  if (!connection) return { connected: false as const };
  return {
    connected: true as const,
    provider: connection.provider,
    enabled: connection.enabled,
    secretSet: Boolean(connection.secret),
    secretHint: connection.secretHint,
    config: connection.config,
    createMode: connection.createMode,
    createStatuses: connection.createStatuses,
    statusMap: connection.statusMap,
    lastError: connection.lastError,
    lastErrorAt: connection.lastErrorAt,
  };
}

function testMessage(provider: PmProvider, targets: { name: string }[]) {
  const label = PM_PROVIDER_LABELS[provider];
  if (provider === "clickup")
    return `Connected to ${label}. Found the list ${targets[0]?.name ?? ""}.`;
  if (provider === "trello") {
    return `Connected to ${label}. Found ${targets.length} board${targets.length === 1 ? "" : "s"}.`;
  }
  const noun = provider === "linear" ? "team" : "project";
  return `Connected to ${label}. Found ${targets.length} ${noun}${targets.length === 1 ? "" : "s"}.`;
}

export const projectManagement = new Hono<AppEnv>()
  .use(requirePermission("manage_settings"))
  .get("/", async (c) => c.json(await snapshot()))

  .put(
    "/",
    vValidator(
      "json",
      v.object({
        provider: v.picklist(PM_PROVIDERS),
        secret: v.optional(
          v.nullable(v.pipe(v.string(), v.trim(), v.minLength(8), v.maxLength(500))),
        ),
        config: configSchema,
        createMode: v.picklist(PM_CREATE_MODES),
        createStatuses: v.pipe(v.array(stateName), v.maxLength(50)),
        statusMap: v.pipe(
          v.record(v.pipe(v.string(), v.maxLength(100)), stateName),
          v.check((map) => Object.keys(map).length <= 50, "Map up to 50 statuses."),
        ),
        enabled: v.boolean(),
      }),
    ),
    async (c) => {
      const body = c.req.valid("json");
      const saved = await readSecret.get();
      const sameProvider = saved?.provider === body.provider;
      const cipher =
        body.secret === undefined
          ? sameProvider
            ? (saved?.secret_cipher ?? "")
            : ""
          : body.secret
            ? encryptSecret(body.secret)
            : "";
      const hash =
        body.secret === undefined
          ? sameProvider
            ? (saved?.secret_hash ?? "")
            : ""
          : body.secret
            ? hashSecret(body.secret)
            : "";
      if (body.enabled && !cipher) {
        return c.json(
          { error: `Add the ${PM_PROVIDER_LABELS[body.provider]} credentials first.` },
          400,
        );
      }
      await upsert.run(
        body.provider,
        body.enabled ? 1 : 0,
        cipher,
        hash,
        JSON.stringify(body.config),
        body.createMode,
        JSON.stringify(body.createStatuses),
        JSON.stringify(body.statusMap),
      );
      await recordAudit(
        c,
        "settings.updated",
        `Changed the ${PM_PROVIDER_LABELS[body.provider]} connection`,
      );
      return c.json(await snapshot());
    },
  )

  .post("/options", rateLimit(20, 60), async (c) => {
    const connection = await pmConnection();
    if (!connection) return c.json({ error: "Save a connection first." }, 400);
    try {
      return c.json(await pmOptions(connection));
    } catch (error) {
      const message = error instanceof PmError ? error.message : "Couldn't load the options.";
      return c.json({ error: message }, 502);
    }
  })

  .post("/test", rateLimit(5, 60), async (c) => {
    const connection = await pmConnection();
    if (!connection) return c.json({ error: "Connect a project tool first." }, 400);
    try {
      const { targets } = await pmOptions(connection);
      return c.json({ ok: true, message: testMessage(connection.provider, targets) });
    } catch (error) {
      const message = error instanceof PmError ? error.message : "The test failed.";
      return c.json({ error: message }, 502);
    }
  })

  .delete("/", async (c) => {
    await removeConnection.run();
    await recordAudit(c, "settings.updated", "Disconnected the project management tool");
    return c.json(await snapshot());
  });

export const postCards = new Hono<AppEnv>()
  .get("/:id/card", requirePermission("dashboard"), vValidator("param", idParam), async (c) => {
    const connection = await pmConnection();
    return c.json({
      card: await cardFor(c.req.valid("param").id),
      connected: Boolean(connection?.enabled && connection.secret),
      provider: connection?.provider ?? null,
    });
  })

  .post(
    "/:id/card",
    requirePermission("change_post_status"),
    rateLimit(20, 60),
    vValidator("param", idParam),
    async (c) => {
      const { id } = c.req.valid("param");
      try {
        const card = await createCard(id, publicOrigin(c));
        if (card) await recordAudit(c, "post.card", `Created card ${card.key} for post #${id}`);
        const connection = await pmConnection();
        return c.json({ card, connected: true, provider: connection?.provider ?? null });
      } catch (error) {
        const message = error instanceof PmError ? error.message : "Couldn't create the card.";
        return c.json({ error: message }, 502);
      }
    },
  )

  .delete(
    "/:id/card",
    requirePermission("change_post_status"),
    vValidator("param", idParam),
    async (c) => {
      const { id } = c.req.valid("param");
      await unlinkCard(id);
      const connection = await pmConnection();
      return c.json({
        card: null,
        connected: Boolean(connection?.enabled && connection.secret),
        provider: connection?.provider ?? null,
      });
    },
  );
