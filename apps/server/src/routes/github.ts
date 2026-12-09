import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { isFollowing } from "../followers";
import {
  applyGithubEvent,
  fallbackTitle,
  type GithubLinkRow,
  githubSecretsSet,
  githubUrl,
  githubWebhookSecret,
  parseGithubUrl,
  refreshLink,
  refreshStale,
  SHIPPABLE_STATES,
  saveGithubToken,
  saveGithubWebhookSecret,
  verifyGithubSignature,
} from "../github";
import { type AppEnv, clientIp, randomToken, rateLimit, requirePermission } from "../middleware";
import { fixedWindow } from "../request-limit";
import { hasPermission } from "../roles";
import { connectedTrackers, DONE_STATE, refreshStaleIssues, serializeIssueLink } from "../trackers";
import { hasVoted } from "../voting";
import { listIssueLinks } from "./issues";

const LINKS_PER_POST = 20;
const RESPONSES_SHOWN = 50;
export const VALIDATION_ANSWERS = ["yes", "partly", "not_yet"] as const;

const idNumber = v.pipe(
  v.string(),
  v.transform(Number),
  v.integer(),
  v.minValue(1),
  v.maxValue(Number.MAX_SAFE_INTEGER),
);
const idParam = v.object({ id: idNumber });
const linkParam = v.object({ id: idNumber, linkId: idNumber });

const linkColumns = `id, post_id, kind, owner, repo, ref, url, public, title, state, fetched_at,
  fetch_error, created_at`;
const listLinks = db.query<GithubLinkRow>(
  `SELECT ${linkColumns} FROM post_github_links WHERE post_id = ? ORDER BY created_at, id`,
);
const findLink = db.query<GithubLinkRow>(
  `SELECT ${linkColumns} FROM post_github_links WHERE id = ? AND post_id = ?`,
);
const countLinks = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM post_github_links WHERE post_id = ?",
);
const insertLink = db.query<GithubLinkRow>(
  `INSERT INTO post_github_links (post_id, kind, owner, repo, ref, url, public, title, created_by)
   VALUES ($post, $kind, $owner, $repo, $ref, $url, $public, $title, $user)
   ON CONFLICT (post_id, kind, owner, repo, ref) DO NOTHING
   RETURNING ${linkColumns}`,
);
const setLinkPublic = db.query<GithubLinkRow>(
  `UPDATE post_github_links SET public = ? WHERE id = ? AND post_id = ? RETURNING ${linkColumns}`,
);
const deleteLink = db.query<{ id: number }>(
  "DELETE FROM post_github_links WHERE id = ? AND post_id = ? RETURNING id",
);
const findPost = db.query<{
  id: number;
  author_id: number | null;
  category: string | null;
  testing: boolean;
}>(
  `SELECT p.id, p.author_id, s.category,
     EXISTS (SELECT 1 FROM post_test_invites t WHERE t.post_id = p.id) AS testing
   FROM posts p LEFT JOIN workflow_statuses s ON s.id = p.status
   WHERE p.id = ?`,
);
const findAnswer = db.query<{ answer: string; comment: string }>(
  "SELECT answer, comment FROM post_validations WHERE post_id = ? AND voter_key = ?",
);
const upsertAnswer = db.query(
  `INSERT INTO post_validations (post_id, voter_key, user_id, author_name, answer, comment)
   VALUES ($post, $key, $user, $name, $answer, $comment)
   ON CONFLICT (post_id, voter_key) DO UPDATE
   SET answer = EXCLUDED.answer, comment = EXCLUDED.comment, author_name = EXCLUDED.author_name,
       user_id = EXCLUDED.user_id, updated_at = EXTRACT(EPOCH FROM NOW())::BIGINT`,
);
const tallyAnswers = db.query<{ answer: string; n: number }>(
  "SELECT answer, COUNT(*)::int AS n FROM post_validations WHERE post_id = ? GROUP BY answer",
);
const listAnswers = db.query<{
  author_name: string;
  answer: string;
  comment: string;
  updated_at: number;
  avatar_url: string | null;
}>(
  `SELECT v.author_name, v.answer, v.comment, v.updated_at, u.avatar_url
   FROM post_validations v LEFT JOIN users u ON u.id = v.user_id
   WHERE v.post_id = ?
   ORDER BY v.updated_at DESC
   LIMIT ${RESPONSES_SHOWN}`,
);

const serializeLink = (row: GithubLinkRow, staff: boolean) => ({
  id: row.id,
  kind: row.kind,
  url: row.url,
  repo: `${row.owner}/${row.repo}`,
  ref: row.ref,
  title: row.title || fallbackTitle(row),
  state: row.state || null,
  public: row.public === 1,
  fetchedAt: row.fetched_at,
  error: staff ? row.fetch_error || null : null,
});

type Answer = (typeof VALIDATION_ANSWERS)[number];

function validationPhase(post: { category: string | null; testing: boolean }) {
  if (post.category === "complete") return "shipped" as const;
  if (post.testing && post.category !== "closed") return "testing" as const;
  return null;
}

function voterKey(user: { id: number } | null, visitorId: string) {
  return user ? `user:${user.id}` : `visitor:${visitorId}`;
}

export const githubPosts = new Hono<AppEnv>()
  .get("/:id/github", vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const post = await findPost.get(id);
    if (!post) return c.json({ error: "Not found" }, 404);
    const user = c.get("user");
    const staff = Boolean(user?.staff) && hasPermission(user?.permissions, "view_development");
    const triage = hasPermission(user?.permissions, "manage_posts");
    const rows = await listLinks.all(id);
    refreshStale(rows);
    const visible = staff ? rows : rows.filter((row) => row.public === 1);
    const issueRows = await listIssueLinks.all(id);
    refreshStaleIssues(issueRows);
    const issues = staff ? issueRows : issueRows.filter((row) => row.public === 1);
    const phase = validationPhase(post);
    const open = phase !== null;
    const visitorId = c.get("visitorId");
    const canAnswer =
      open &&
      !user?.suspended &&
      ((user !== null && post.author_id === user.id) ||
        (user !== null && (await isFollowing(id, user.id))) ||
        (await hasVoted(id, visitorId, user?.id ?? null)));
    const mine = canAnswer ? ((await findAnswer.get(id, voterKey(user, visitorId))) ?? null) : null;
    const tally = triage
      ? (Object.fromEntries(VALIDATION_ANSWERS.map((answer) => [answer, 0])) as Record<
          Answer,
          number
        >)
      : null;
    if (tally) {
      for (const row of await tallyAnswers.all(id)) tally[row.answer as Answer] = row.n;
    }
    return c.json({
      links: visible.map((row) => serializeLink(row, staff)),
      shippable:
        visible.some((row) => SHIPPABLE_STATES.includes(row.state)) ||
        issues.some((row) => row.state === DONE_STATE),
      issues: issues.map((row) => serializeIssueLink(row, staff)),
      trackers: staff && triage ? await connectedTrackers() : null,
      validation: {
        open,
        phase,
        canAnswer,
        mine: mine ? { answer: mine.answer as Answer, comment: mine.comment } : null,
        tally,
        responses: triage
          ? (await listAnswers.all(id)).map((row) => ({
              authorName: row.author_name,
              authorAvatar: row.avatar_url || null,
              answer: row.answer as Answer,
              comment: row.comment,
              updatedAt: row.updated_at,
            }))
          : null,
      },
    });
  })

  .post(
    "/:id/github",
    requirePermission("manage_posts"),
    requirePermission("view_development"),
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        url: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(500)),
        public: v.optional(v.boolean(), false),
      }),
    ),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      if (!(await findPost.get(id))) return c.json({ error: "Not found" }, 404);
      const target = parseGithubUrl(body.url);
      if (!target) {
        return c.json({ error: "Paste a link to a GitHub issue, pull request, or release." }, 400);
      }
      if (((await countLinks.get(id))?.n ?? 0) >= LINKS_PER_POST) {
        return c.json({ error: `A suggestion can have up to ${LINKS_PER_POST} links.` }, 400);
      }
      const row = await insertLink.get({
        post: id,
        ...target,
        url: githubUrl(target),
        public: body.public ? 1 : 0,
        title: "",
        user: c.get("user")?.id ?? null,
      });
      if (!row) return c.json({ error: "That link is already on this suggestion." }, 409);
      await refreshLink(row);
      const fresh = (await findLink.get(row.id, id)) ?? row;
      await recordAudit(c, "post.github_linked", `Linked ${row.url} to post #${id}`);
      return c.json(serializeLink(fresh, true), 201);
    },
  )

  .patch(
    "/:id/github/:linkId",
    requirePermission("manage_posts"),
    requirePermission("view_development"),
    vValidator("param", linkParam),
    vValidator("json", v.object({ public: v.boolean() })),
    async (c) => {
      const { id, linkId } = c.req.valid("param");
      const row = await setLinkPublic.get(c.req.valid("json").public ? 1 : 0, linkId, id);
      if (!row) return c.json({ error: "Not found" }, 404);
      return c.json(serializeLink(row, true));
    },
  )

  .delete(
    "/:id/github/:linkId",
    requirePermission("manage_posts"),
    requirePermission("view_development"),
    vValidator("param", linkParam),
    async (c) => {
      const { id, linkId } = c.req.valid("param");
      if (!(await deleteLink.get(linkId, id))) return c.json({ error: "Not found" }, 404);
      return c.json({ ok: true as const });
    },
  )

  .post(
    "/:id/github/refresh",
    requirePermission("manage_posts"),
    requirePermission("view_development"),
    rateLimit(10, 60),
    vValidator("param", idParam),
    async (c) => {
      const { id } = c.req.valid("param");
      const rows = await listLinks.all(id);
      await Promise.all(rows.map((row) => refreshLink(row)));
      return c.json((await listLinks.all(id)).map((row) => serializeLink(row, true)));
    },
  )

  .put(
    "/:id/validation",
    rateLimit(10, 60),
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        answer: v.picklist(VALIDATION_ANSWERS),
        comment: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(1000)), ""),
      }),
    ),
    async (c) => {
      const { id } = c.req.valid("param");
      const { answer, comment } = c.req.valid("json");
      const post = await findPost.get(id);
      if (!post) return c.json({ error: "Not found" }, 404);
      if (!validationPhase(post)) {
        return c.json({ error: "You can answer once this has shipped." }, 400);
      }
      const user = c.get("user");
      if (user?.suspended) return c.json({ error: "Your account has been suspended." }, 403);
      const visitorId = c.get("visitorId");
      const allowed =
        (user !== null && post.author_id === user.id) ||
        (user !== null && (await isFollowing(id, user.id))) ||
        (await hasVoted(id, visitorId, user?.id ?? null));
      if (!allowed) {
        return c.json({ error: "Only people who voted for or follow this can answer." }, 403);
      }
      await upsertAnswer.run({
        post: id,
        key: voterKey(user, visitorId),
        user: user?.id ?? null,
        name: user?.name ?? c.get("identity")?.name ?? "Guest",
        answer,
        comment,
      });
      return c.json({ answer, comment });
    },
  );

export const github = new Hono<AppEnv>()
  .get("/settings", requirePermission("manage_settings"), async (c) => {
    const set = await githubSecretsSet();
    return c.json({ tokenSet: set.token, webhookSecretSet: set.webhook });
  })

  .patch(
    "/settings",
    requirePermission("manage_settings"),
    vValidator(
      "json",
      v.object({
        token: v.nullable(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(400))),
      }),
    ),
    async (c) => {
      const { token } = c.req.valid("json");
      await saveGithubToken(token);
      await recordAudit(
        c,
        "settings.github",
        token ? "Saved a GitHub access token" : "Removed the GitHub access token",
      );
      const set = await githubSecretsSet();
      return c.json({ tokenSet: set.token, webhookSecretSet: set.webhook });
    },
  )

  .post("/webhook-secret", requirePermission("manage_settings"), async (c) => {
    const secret = randomToken(32);
    await saveGithubWebhookSecret(secret);
    await recordAudit(c, "settings.github", "Created a new GitHub webhook secret");
    return c.json({ secret });
  })

  .delete("/webhook-secret", requirePermission("manage_settings"), async (c) => {
    await saveGithubWebhookSecret(null);
    await recordAudit(c, "settings.github", "Turned off the GitHub webhook");
    return c.json({ ok: true as const });
  });

const allowWebhook = fixedWindow(300, 60);

export const githubWebhook = new Hono<AppEnv>().post(
  "/webhook",
  bodyLimit({ maxSize: 1024 * 1024 }),
  async (c) => {
    if (!allowWebhook(clientIp(c) ?? "github")) return c.json({ error: "Too many requests" }, 429);
    const secret = await githubWebhookSecret();
    if (!secret) return c.json({ error: "Not found" }, 404);
    const body = await c.req.text();
    if (!verifyGithubSignature(secret, body, c.req.header("x-hub-signature-256") ?? "")) {
      return c.json({ error: "Invalid signature" }, 401);
    }
    const event = c.req.header("x-github-event") ?? "";
    if (event === "ping") return c.json({ ok: true, updated: 0 });
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return c.json({ error: "Invalid payload" }, 400);
    }
    if (!payload || typeof payload !== "object") return c.json({ error: "Invalid payload" }, 400);
    const updated = await applyGithubEvent(event, payload);
    return c.json({ ok: true, updated });
  },
);
