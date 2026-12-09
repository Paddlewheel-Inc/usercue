import { vValidator } from "@hono/valibot-validator";
import { ISSUE_TRACKER_LABELS, ISSUE_TRACKERS, type IssueTracker } from "@usercue/shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { verifyGithubSignature } from "../github";
import { type AppEnv, clientIp, randomToken, rateLimit, requirePermission } from "../middleware";
import { fixedWindow } from "../request-limit";
import {
  connectedTrackers,
  fetchIssue,
  freshLinearTimestamp,
  type IssueLinkRow,
  issueLinkColumns,
  jiraSiteHost,
  normaliseJiraSite,
  parseIssueRef,
  refreshIssueLink,
  refreshMatchingIssues,
  saveJiraAccount,
  saveJiraToken,
  saveJiraWebhookSecret,
  saveLinearKey,
  saveLinearWebhookSecret,
  serializeIssueLink,
  storeFailure,
  storeSnapshot,
  TrackerError,
  testTracker,
  trackerSettings,
  trackerWebhookSecret,
  verifyLinearSignature,
} from "../trackers";

const LINKS_PER_POST = 20;

const idNumber = v.pipe(
  v.string(),
  v.transform(Number),
  v.integer(),
  v.minValue(1),
  v.maxValue(Number.MAX_SAFE_INTEGER),
);
const idParam = v.object({ id: idNumber });
const linkParam = v.object({ id: idNumber, linkId: idNumber });

export const listIssueLinks = db.query<IssueLinkRow>(
  `SELECT ${issueLinkColumns} FROM post_issue_links WHERE post_id = ? ORDER BY created_at, id`,
);
const findLink = db.query<IssueLinkRow>(
  `SELECT ${issueLinkColumns} FROM post_issue_links WHERE id = ? AND post_id = ?`,
);
const countLinks = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM post_issue_links WHERE post_id = ?",
);
const insertLink = db.query<IssueLinkRow>(
  `INSERT INTO post_issue_links (post_id, provider, key, url, public, created_by)
   VALUES ($post, $provider, $key, $url, $public, $user)
   ON CONFLICT (post_id, provider, key) DO NOTHING
   RETURNING ${issueLinkColumns}`,
);
const setLinkPublic = db.query<IssueLinkRow>(
  `UPDATE post_issue_links SET public = ? WHERE id = ? AND post_id = ? RETURNING ${issueLinkColumns}`,
);
const deleteLink = db.query<{ id: number }>(
  "DELETE FROM post_issue_links WHERE id = ? AND post_id = ? RETURNING id",
);
const postExists = db.query<{ id: number }>("SELECT id FROM posts WHERE id = ?");

const manage = [requirePermission("manage_posts"), requirePermission("view_development")] as const;

export const issuePosts = new Hono<AppEnv>()
  .post(
    "/:id/issues",
    ...manage,
    rateLimit(30, 60),
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        ref: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(500)),
        provider: v.optional(v.picklist(ISSUE_TRACKERS)),
        public: v.optional(v.boolean(), false),
      }),
    ),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      if (!(await postExists.get(id))) return c.json({ error: "Not found" }, 404);
      const ref = parseIssueRef(body.ref);
      if (!ref) {
        return c.json(
          { error: "Paste a Linear or Jira issue link, or a key such as ABC-123." },
          400,
        );
      }
      const connected = await connectedTrackers();
      let provider: IssueTracker | null = ref.provider;
      if (provider && body.provider && body.provider !== provider) {
        return c.json({ error: `That looks like a ${ISSUE_TRACKER_LABELS[provider]} issue.` }, 400);
      }
      provider ??= body.provider ?? null;
      if (!provider) {
        if (connected.linear && connected.jira) {
          return c.json({ error: "Choose whether this is a Linear or a Jira issue." }, 400);
        }
        provider = connected.linear ? "linear" : connected.jira ? "jira" : null;
      }
      if (!provider) {
        return c.json({ error: "Connect Linear or Jira in Settings, Integrations first." }, 400);
      }
      if (!connected[provider]) {
        return c.json(
          { error: `Connect ${ISSUE_TRACKER_LABELS[provider]} in Settings, Integrations first.` },
          400,
        );
      }
      if (ref.host && ref.host !== (await jiraSiteHost())) {
        return c.json(
          { error: "That link is from a different Jira site than the one in Settings." },
          400,
        );
      }
      if (((await countLinks.get(id))?.n ?? 0) >= LINKS_PER_POST) {
        return c.json({ error: `A suggestion can have up to ${LINKS_PER_POST} issue links.` }, 400);
      }
      let snapshot: Awaited<ReturnType<typeof fetchIssue>> | null = null;
      let failure = "";
      try {
        snapshot = await fetchIssue(provider, ref.key);
      } catch (error) {
        if (error instanceof TrackerError && error.permanent) {
          return c.json({ error: error.message }, 400);
        }
        failure =
          error instanceof TrackerError
            ? error.message
            : `Could not reach ${ISSUE_TRACKER_LABELS[provider]}.`;
      }
      const row = await insertLink.get({
        post: id,
        provider,
        key: snapshot?.key ?? ref.key,
        url: snapshot?.url ?? "",
        public: body.public ? 1 : 0,
        user: c.get("user")?.id ?? null,
      });
      if (!row) return c.json({ error: "That issue is already on this suggestion." }, 409);
      if (snapshot) {
        await storeSnapshot(row.id, snapshot);
      } else {
        await storeFailure(row.id, failure);
      }
      const fresh = (await findLink.get(row.id, id)) ?? row;
      await recordAudit(
        c,
        "post.issue_linked",
        `Linked ${ISSUE_TRACKER_LABELS[provider]} issue ${fresh.key} to post #${id}`,
      );
      return c.json(serializeIssueLink(fresh, true), 201);
    },
  )

  .patch(
    "/:id/issues/:linkId",
    ...manage,
    vValidator("param", linkParam),
    vValidator("json", v.object({ public: v.boolean() })),
    async (c) => {
      const { id, linkId } = c.req.valid("param");
      const row = await setLinkPublic.get(c.req.valid("json").public ? 1 : 0, linkId, id);
      if (!row) return c.json({ error: "Not found" }, 404);
      return c.json(serializeIssueLink(row, true));
    },
  )

  .delete("/:id/issues/:linkId", ...manage, vValidator("param", linkParam), async (c) => {
    const { id, linkId } = c.req.valid("param");
    if (!(await deleteLink.get(linkId, id))) return c.json({ error: "Not found" }, 404);
    return c.json({ ok: true as const });
  })

  .post(
    "/:id/issues/refresh",
    ...manage,
    rateLimit(10, 60),
    vValidator("param", idParam),
    async (c) => {
      const { id } = c.req.valid("param");
      const rows = await listIssueLinks.all(id);
      await Promise.all(rows.map((row) => refreshIssueLink(row)));
      return c.json((await listIssueLinks.all(id)).map((row) => serializeIssueLink(row, true)));
    },
  );

const secretInput = v.optional(
  v.nullable(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(500))),
);

export const trackers = new Hono<AppEnv>()
  .use(requirePermission("manage_settings"))
  .get("/settings", async (c) => c.json(await trackerSettings()))

  .patch(
    "/linear",
    vValidator("json", v.object({ apiKey: secretInput, webhookSecret: secretInput })),
    async (c) => {
      const body = c.req.valid("json");
      if (body.apiKey !== undefined) {
        await saveLinearKey(body.apiKey);
        await recordAudit(
          c,
          "settings.linear",
          body.apiKey ? "Saved a Linear API key" : "Removed the Linear API key",
        );
      }
      if (body.webhookSecret !== undefined) {
        await saveLinearWebhookSecret(body.webhookSecret);
        await recordAudit(
          c,
          "settings.linear",
          body.webhookSecret ? "Saved the Linear webhook secret" : "Turned off the Linear webhook",
        );
      }
      return c.json(await trackerSettings());
    },
  )

  .patch(
    "/jira",
    vValidator(
      "json",
      v.object({
        site: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(300))),
        email: v.optional(
          v.union([v.literal(""), v.pipe(v.string(), v.trim(), v.email(), v.maxLength(200))]),
        ),
        apiToken: secretInput,
      }),
    ),
    async (c) => {
      const body = c.req.valid("json");
      const current = await trackerSettings();
      let site = current.jira.site;
      if (body.site !== undefined) {
        if (body.site === "") {
          site = "";
        } else {
          const clean = normaliseJiraSite(body.site);
          if (!clean) {
            return c.json(
              { error: "Use your Jira Cloud address, like https://your-team.atlassian.net." },
              400,
            );
          }
          site = clean;
        }
      }
      const email = body.email ?? current.jira.email;
      await saveJiraAccount(site, email);
      if (body.apiToken !== undefined) await saveJiraToken(body.apiToken);
      await recordAudit(c, "settings.jira", "Changed the Jira connection");
      return c.json(await trackerSettings());
    },
  )

  .post("/jira/webhook-secret", async (c) => {
    const secret = randomToken(32);
    await saveJiraWebhookSecret(secret);
    await recordAudit(c, "settings.jira", "Created a new Jira webhook secret");
    return c.json({ secret });
  })

  .delete("/jira/webhook-secret", async (c) => {
    await saveJiraWebhookSecret(null);
    await recordAudit(c, "settings.jira", "Turned off the Jira webhook");
    return c.json({ ok: true as const });
  })

  .post(
    "/:provider/test",
    rateLimit(10, 60),
    vValidator("param", v.object({ provider: v.picklist(ISSUE_TRACKERS) })),
    async (c) => {
      try {
        return c.json({
          ok: true as const,
          message: await testTracker(c.req.valid("param").provider),
        });
      } catch (error) {
        const message =
          error instanceof TrackerError ? error.message : "The connection test failed.";
        return c.json({ error: message }, 502);
      }
    },
  );

const allowWebhook = fixedWindow(300, 60);

async function readSigned(
  provider: IssueTracker,
  body: string,
  verify: (secret: string) => boolean,
): Promise<{ status: 404 | 401 | 400 } | { payload: Record<string, unknown> }> {
  const secret = await trackerWebhookSecret(provider);
  if (!secret) return { status: 404 };
  if (!verify(secret)) return { status: 401 };
  try {
    const payload = JSON.parse(body);
    if (!payload || typeof payload !== "object") return { status: 400 };
    return { payload };
  } catch {
    return { status: 400 };
  }
}

const refusal = { 404: "Not found", 401: "Invalid signature", 400: "Invalid payload" } as const;

const text = (value: unknown) => (typeof value === "string" ? value : "");

export const linearWebhook = new Hono<AppEnv>().post(
  "/webhook",
  bodyLimit({ maxSize: 1024 * 1024 }),
  async (c) => {
    if (!allowWebhook(clientIp(c) ?? "linear")) return c.json({ error: "Too many requests" }, 429);
    const body = await c.req.text();
    const signature = c.req.header("linear-signature") ?? "";
    const result = await readSigned("linear", body, (secret) =>
      verifyLinearSignature(secret, body, signature),
    );
    if ("status" in result) return c.json({ error: refusal[result.status] }, result.status);
    const { payload } = result;
    if (!freshLinearTimestamp(payload.webhookTimestamp)) {
      return c.json({ error: "Stale webhook" }, 401);
    }
    if (payload.type !== "Issue") return c.json({ ok: true, updated: 0 });
    const data = (payload.data ?? {}) as Record<string, unknown>;
    const updated = await refreshMatchingIssues("linear", text(data.id), text(data.identifier));
    return c.json({ ok: true, updated });
  },
);

export const jiraWebhook = new Hono<AppEnv>().post(
  "/webhook",
  bodyLimit({ maxSize: 1024 * 1024 }),
  async (c) => {
    if (!allowWebhook(clientIp(c) ?? "jira")) return c.json({ error: "Too many requests" }, 429);
    const body = await c.req.text();
    const signature = c.req.header("x-hub-signature") ?? "";
    const result = await readSigned("jira", body, (secret) =>
      verifyGithubSignature(secret, body, signature),
    );
    if ("status" in result) return c.json({ error: refusal[result.status] }, result.status);
    const issue = (result.payload.issue ?? {}) as Record<string, unknown>;
    if (!text(issue.id) && !text(issue.key)) return c.json({ ok: true, updated: 0 });
    const updated = await refreshMatchingIssues("jira", text(issue.id), text(issue.key));
    return c.json({ ok: true, updated });
  },
);
