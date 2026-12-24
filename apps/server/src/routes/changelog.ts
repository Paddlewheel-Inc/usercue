import {
  CHANGELOG_LIMITS,
  CHANGELOG_PUBLICATION_STATUSES,
  CHANGELOG_REACTION_IDS,
  type ChangelogReaction,
  changelogPublicationStatus,
  changelogSectionChip,
  changelogSectionLabel,
  isEmptyHtml,
  LIMITS,
  markdownToHtml,
  type Permission,
  resolveChangelogPublication,
  sanitizeHtml,
} from "@usercue/shared";
import { Hono } from "hono";
import { etag } from "hono/etag";
import * as v from "valibot";
import { announceChangelog, refreshChangelog } from "../announce";
import { automodRefusal, checkAutomod } from "../automod";
import { claimCooldown, cooldownFor, cooldownRefusal } from "../cooldowns";
import { db } from "../db";
import { forgetPublishedUpdates } from "../embed";
import { emailEnabled } from "../mail";
import { notifyMentions } from "../mentions";
import { type AppEnv, rateLimit, requirePermission, requireTeam, requireUser } from "../middleware";
import { publicOrigin } from "../oauth";
import { emailOrigin } from "../origin";
import {
  hasPermission,
  parsePermissions,
  readRoles,
  userPermissionsSql,
  userRolesSql,
} from "../roles";
import { optionalStepUpError } from "../two-factor";
import { vValidator } from "../validator";
import { postVisibleSql, type Viewer, viewerOf, viewerParams } from "../visibility";
import { changelogFlags } from "../workspace";

const idParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});

const commentParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
  commentId: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});

const postId = v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1)));

const postIds = v.pipe(
  v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
  v.maxLength(CHANGELOG_LIMITS.suggestions),
);

const contributorIds = v.pipe(
  v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
  v.maxLength(CHANGELOG_LIMITS.contributors),
);

const imageUrl = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(200),
  v.check(
    (value) => !value || /^\/api\/uploads\/[A-Za-z0-9._-]+$/.test(value),
    "Use an uploaded image.",
  ),
);

const publicationFields = {
  publicationStatus: v.optional(v.picklist(CHANGELOG_PUBLICATION_STATUSES)),
  publishAt: v.optional(
    v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(8_640_000_000_000)),
  ),
};

const entryBody = v.object({
  ...publicationFields,
  title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(LIMITS.title)),
  body: v.optional(v.pipe(v.string(), v.maxLength(LIMITS.body)), ""),
  markdown: v.optional(v.pipe(v.string(), v.maxLength(LIMITS.body))),
  postId: v.optional(postId),
  postIds: v.optional(postIds),
  imageUrl: v.optional(imageUrl, ""),
  contributorIds: v.optional(contributorIds, []),
});

const entryPatch = v.object({
  ...publicationFields,
  title: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(LIMITS.title))),
  body: v.optional(v.pipe(v.string(), v.maxLength(LIMITS.body))),
  markdown: v.optional(v.pipe(v.string(), v.maxLength(LIMITS.body))),
  postId: v.optional(postId),
  postIds: v.optional(postIds),
  imageUrl: v.optional(imageUrl),
  contributorIds: v.optional(contributorIds),
});

const commentBody = v.object({
  body: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(LIMITS.comment)),
});

const reactionBody = v.object({
  reaction: v.picklist(CHANGELOG_REACTION_IDS),
});

interface EntryRow {
  id: number;
  title: string;
  body: string;
  body_markdown: string;
  author_id: number | null;
  author_name: string;
  author_avatar: string | null;
  author_roles: unknown;
  author_role_perms: string | null;
  comment_count: number;
  image_url: string;
  created_at: number;
  updated_at: number;
  published_at: number | null;
}

interface CommentRow {
  id: number;
  entry_id: number;
  author_id: number | null;
  author_name: string;
  body: string;
  is_team: number;
  created_at: number;
  author_avatar: string | null;
  author_kind: string | null;
  author_roles: unknown;
  author_role_perms: string | null;
}

interface ReactionRow {
  entry_id: number;
  reaction: string;
  user_id: number;
  name: string;
  avatar_url: string | null;
}

interface ReactionPerson {
  name: string;
  avatarUrl: string | null;
}

interface PackedReaction {
  id: ChangelogReaction;
  count: number;
  mine: boolean;
  people: ReactionPerson[];
}

interface SectionRow {
  id: number;
  entry_id: number;
  label: string;
  body: string;
  position: number;
}

interface ContributorRow {
  entry_id: number;
  user_id: number;
  name: string;
  avatar_url: string | null;
  position: number;
}

interface PostLinkRow {
  entry_id: number;
  post_id: number;
  title: string;
}

interface PersonRow {
  id: number;
  name: string;
  avatar_url: string | null;
}

const ENTRY_SELECT = `
  SELECT e.id, e.title, e.body, e.body_markdown, e.author_id, e.author_name, e.image_url,
         e.created_at, e.updated_at, e.published_at,
         u.avatar_url AS author_avatar,
         ${userRolesSql("u.id")} AS author_roles,
         ${userPermissionsSql("u.id")} AS author_role_perms,
         (SELECT COUNT(*)::int FROM changelog_comments c WHERE c.entry_id = e.id) AS comment_count
  FROM changelog_entries e
  LEFT JOIN users u ON u.id = e.author_id
`;

const PUBLIC_ENTRY =
  "e.published_at IS NOT NULL AND e.published_at <= FLOOR(EXTRACT(EPOCH FROM NOW()))::BIGINT";
const listEntries = db.query<EntryRow>(
  `${ENTRY_SELECT} WHERE ${PUBLIC_ENTRY} ORDER BY e.published_at DESC, e.id DESC`,
);
const FEED_SIZE = 50;
const listFeedEntries = db.query<EntryRow>(
  `${ENTRY_SELECT} WHERE ${PUBLIC_ENTRY} ORDER BY e.published_at DESC, e.id DESC LIMIT ${FEED_SIZE}`,
);
const listStaffEntries = db.query<EntryRow>(
  `${ENTRY_SELECT} ORDER BY COALESCE(e.published_at, e.created_at) DESC, e.id DESC`,
);
const findEntry = db.query<EntryRow>(`${ENTRY_SELECT} WHERE e.id = ?`);
const insertEntry = db.query<{ id: number }>(
  `INSERT INTO changelog_entries (title, body, body_markdown, author_id, author_name, image_url, published_at)
   VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
);
const updateEntry = db.query(
  `UPDATE changelog_entries
   SET title = ?, body = ?, body_markdown = ?, image_url = ?, published_at = ?,
       updated_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ?`,
);
const findFeedback = db.query<{ id: number }>("SELECT id FROM posts WHERE id = ?");
const deleteEntry = db.query("DELETE FROM changelog_entries WHERE id = ?");

const listComments = db.query<CommentRow>(
  `SELECT c.id, c.entry_id, c.author_id, c.author_name, c.body, c.is_team, c.created_at,
          u.avatar_url AS author_avatar, u.kind AS author_kind,
          ${userRolesSql("u.id")} AS author_roles,
          ${userPermissionsSql("u.id")} AS author_role_perms
   FROM changelog_comments c
   LEFT JOIN users u ON u.id = c.author_id
    WHERE c.entry_id = ?
   ORDER BY c.created_at, c.id`,
);
const findComment = db.query<CommentRow>(
  `SELECT c.id, c.entry_id, c.author_id, c.author_name, c.body, c.is_team, c.created_at,
          u.avatar_url AS author_avatar, u.kind AS author_kind,
          ${userRolesSql("u.id")} AS author_roles,
          ${userPermissionsSql("u.id")} AS author_role_perms
   FROM changelog_comments c
   LEFT JOIN users u ON u.id = c.author_id
    WHERE c.id = ? AND c.entry_id = ?`,
);
const insertComment = db.query<{ id: number }>(
  `INSERT INTO changelog_comments (entry_id, author_id, author_name, body, is_team)
   VALUES (?, ?, ?, ?, ?) RETURNING id`,
);
const deleteComment = db.query("DELETE FROM changelog_comments WHERE id = ? AND entry_id = ?");

const listReactions = db.query<ReactionRow>(
  `SELECT r.entry_id, r.reaction, r.user_id, u.name, u.avatar_url
   FROM changelog_reactions r
   JOIN users u ON u.id = r.user_id
   ORDER BY r.created_at, r.user_id`,
);
const reactionsFor = db.query<ReactionRow>(
  `SELECT r.entry_id, r.reaction, r.user_id, u.name, u.avatar_url
   FROM changelog_reactions r
   JOIN users u ON u.id = r.user_id
   WHERE r.entry_id = ?
   ORDER BY r.created_at, r.user_id`,
);
const removeReaction = db.query<{ entry_id: number }>(
  `DELETE FROM changelog_reactions
   WHERE entry_id = ? AND user_id = ? AND reaction = ?
   RETURNING entry_id`,
);
const addReaction = db.query(
  `INSERT INTO changelog_reactions (entry_id, user_id, reaction)
   VALUES (?, ?, ?)
   ON CONFLICT (entry_id, user_id, reaction) DO NOTHING`,
);

const listAllSections = db.query<SectionRow>(
  "SELECT id, entry_id, label, body, position FROM changelog_sections ORDER BY entry_id, position, id",
);
const sectionsForEntries = db.query<SectionRow>(
  `SELECT id, entry_id, label, body, position FROM changelog_sections
   WHERE entry_id = ANY (SELECT value::int FROM jsonb_array_elements_text($ids::text::jsonb))
   ORDER BY entry_id, position, id`,
);
const sectionsFor = db.query<SectionRow>(
  "SELECT id, entry_id, label, body, position FROM changelog_sections WHERE entry_id = ? ORDER BY position, id",
);
const clearSections = db.query("DELETE FROM changelog_sections WHERE entry_id = ?");
const listAllContributors = db.query<ContributorRow>(
  `SELECT c.entry_id, c.position, u.id AS user_id, u.name, u.avatar_url
   FROM changelog_contributors c
   JOIN users u ON u.id = c.user_id
   ORDER BY c.entry_id, c.position, u.id`,
);
const contributorsFor = db.query<ContributorRow>(
  `SELECT c.entry_id, c.position, u.id AS user_id, u.name, u.avatar_url
   FROM changelog_contributors c
   JOIN users u ON u.id = c.user_id
   WHERE c.entry_id = ?
   ORDER BY c.position, u.id`,
);
const listAllPostLinks = db.query<PostLinkRow>(
  `SELECT l.entry_id, l.post_id, p.title
   FROM changelog_posts l
   JOIN posts p ON p.id = l.post_id
   JOIN boards b ON b.id = p.board_id
   WHERE ${postVisibleSql("p", "b")}
   ORDER BY l.entry_id, l.position, l.post_id`,
);
const postLinksFor = db.query<PostLinkRow>(
  `SELECT l.entry_id, l.post_id, p.title
   FROM changelog_posts l
   JOIN posts p ON p.id = l.post_id
   JOIN boards b ON b.id = p.board_id
   WHERE l.entry_id = $entry AND ${postVisibleSql("p", "b")}
   ORDER BY l.position, l.post_id`,
);
const clearPostLinks = db.query("DELETE FROM changelog_posts WHERE entry_id = ?");
const insertPostLink = db.query(
  "INSERT INTO changelog_posts (entry_id, post_id, position) VALUES (?, ?, ?)",
);
const clearContributors = db.query("DELETE FROM changelog_contributors WHERE entry_id = ?");
const insertContributor = db.query(
  "INSERT INTO changelog_contributors (entry_id, user_id, position) VALUES (?, ?, ?)",
);
const findUser = db.query<{ id: number }>("SELECT id FROM users WHERE id = ?");
const listPeople = db.query<PersonRow>(
  "SELECT id, name, avatar_url FROM users WHERE suspended = 0 AND kind = 'person' ORDER BY lower(name), id",
);

function roleBadges(roles: unknown, permissions: string | null) {
  if (!hasPermission(parsePermissions(permissions), "dashboard")) return [];
  return readRoles(roles);
}

function cleanBody(html: string) {
  const clean = sanitizeHtml(html);
  return isEmptyHtml(clean) ? "" : clean;
}

function entryContent(input: { body?: string; markdown?: string }) {
  if (input.markdown !== undefined) {
    return {
      html: cleanBody(markdownToHtml(input.markdown, { headings: true, sections: true })),
      markdown: input.markdown,
    };
  }
  if (input.body === undefined) return undefined;
  return { html: cleanBody(input.body), markdown: "" };
}

function packReactions(
  rows: ReactionRow[],
  userId: number | null,
  enabled: boolean,
): PackedReaction[] {
  if (!enabled) return [];
  const known = new Set<string>(CHANGELOG_REACTION_IDS);
  const counts = new Map<string, { count: number; mine: boolean; people: ReactionPerson[] }>();
  for (const row of rows) {
    if (!known.has(row.reaction)) continue;
    const current = counts.get(row.reaction) ?? { count: 0, mine: false, people: [] };
    current.count += 1;
    if (userId !== null && row.user_id === userId) current.mine = true;
    if (current.people.length < 12) {
      current.people.push({ name: row.name, avatarUrl: row.avatar_url || null });
    }
    counts.set(row.reaction, current);
  }
  return CHANGELOG_REACTION_IDS.flatMap((id) => {
    const row = counts.get(id);
    if (!row) return [];
    return [{ id, count: row.count, mine: row.mine, people: row.people }];
  });
}

function groupByEntry<T extends { entry_id: number }>(rows: T[]) {
  const map = new Map<number, T[]>();
  for (const row of rows) {
    const list = map.get(row.entry_id) ?? [];
    list.push(row);
    map.set(row.entry_id, list);
  }
  return map;
}

function serializeContributors(rows: ContributorRow[]) {
  return rows.map((row) => ({
    id: row.user_id,
    name: row.name,
    avatarUrl: row.avatar_url || null,
  }));
}

function legacySectionHtml(sections: SectionRow[]) {
  return sections
    .flatMap((section) => {
      const body = cleanBody(section.body);
      if (!body) return [];
      const label = changelogSectionLabel(section.label);
      const chip = label ? `${changelogSectionChip(label)} ` : `<strong>${section.label}</strong> `;
      return [`<p>${chip}${body}</p>`];
    })
    .join("");
}

function entryBodyHtml(body: string, sections: SectionRow[]) {
  const legacy = legacySectionHtml(sections);
  if (!legacy) return body;
  return body ? `${body}${legacy}` : legacy;
}

function serializeEntry(
  row: EntryRow,
  reactions: PackedReaction[],
  commentsOn: boolean,
  sections: SectionRow[],
  contributors: ContributorRow[],
  posts: PostLinkRow[],
  staff: boolean,
) {
  const linkedPosts = posts.map((post) => ({ id: post.post_id, title: post.title }));
  return {
    id: row.id,
    title: row.title,
    body: entryBodyHtml(row.body, sections),
    markdown: staff ? row.body_markdown : null,
    authorName: row.author_name,
    authorAvatar: row.author_avatar || null,
    authorRoles: roleBadges(row.author_roles, row.author_role_perms),
    commentCount: commentsOn ? row.comment_count : 0,
    reactions,
    contributors: serializeContributors(contributors),
    linkedPosts,
    linkedPost: linkedPosts[0] ?? null,
    imageUrl: row.image_url.trim() || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
    publicationStatus: changelogPublicationStatus(row.published_at, Math.floor(Date.now() / 1000)),
  };
}

async function resolveContributors(ids: number[]) {
  const unique: number[] = [];
  for (const id of ids) {
    if (!unique.includes(id)) unique.push(id);
  }
  for (const id of unique) {
    if (!(await findUser.get(id))) return undefined;
  }
  return unique;
}

async function writeExtras(
  entryId: number,
  contributorIds: number[] | undefined,
  linkedIds: number[] | undefined,
) {
  await clearSections.run(entryId);
  if (linkedIds) {
    await clearPostLinks.run(entryId);
    for (const [i, id] of linkedIds.entries()) {
      await insertPostLink.run(entryId, id, i);
    }
  }
  if (contributorIds) {
    await clearContributors.run(entryId);
    for (const [i, userId] of contributorIds.entries()) {
      await insertContributor.run(entryId, userId, i);
    }
  }
}

async function resolveLinkedPosts(input: {
  postIds?: number[];
  postId?: number | null;
}): Promise<number[] | undefined | null> {
  const requested = input.postIds ?? (input.postId === undefined ? undefined : [input.postId ?? 0]);
  if (requested === undefined) return null;
  const unique: number[] = [];
  for (const id of requested) {
    if (id > 0 && !unique.includes(id)) unique.push(id);
  }
  for (const id of unique) {
    if (!(await findFeedback.get(id))) return undefined;
  }
  return unique;
}

function moderates(user: { permissions: Permission[]; suspended: boolean }) {
  return !user.suspended && hasPermission(user.permissions, "delete_posts");
}

function serializeComment(row: CommentRow, viewer: { id: number; staff: boolean } | null) {
  const canDelete = Boolean(viewer && (viewer.staff || viewer.id === row.author_id));
  return {
    id: row.id,
    authorName: row.author_name,
    authorAvatar: row.author_avatar || null,
    bot: row.author_kind === "bot",
    authorRoles: roleBadges(row.author_roles, row.author_role_perms),
    body: row.body,
    isTeam: row.is_team === 1,
    createdAt: row.created_at,
    canDelete,
  };
}

function rssUrl(origin: string) {
  return `${origin}/api/changelog/rss`;
}

function xmlEscape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function cdata(value: string) {
  return `<![CDATA[${value.replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
}

function feedXml(origin: string, entries: EntryRow[], sections: Map<number, SectionRow[]>) {
  const items = entries
    .map((entry) => {
      const link = `${origin}/changelog/${entry.id}`;
      const when = new Date((entry.published_at ?? entry.created_at) * 1000).toUTCString();
      const html = entryBodyHtml(entry.body, sections.get(entry.id) ?? []) || entry.title;
      return [
        "<item>",
        `<title>${xmlEscape(entry.title)}</title>`,
        `<link>${xmlEscape(link)}</link>`,
        `<guid isPermaLink="true">${xmlEscape(link)}</guid>`,
        `<pubDate>${when}</pubDate>`,
        `<dc:creator>${xmlEscape(entry.author_name)}</dc:creator>`,
        `<description>${cdata(html)}</description>`,
        "</item>",
      ].join("");
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
<title>Changelog</title>
<link>${xmlEscape(`${origin}/changelog`)}</link>
<description>Product updates</description>
<atom:link href="${xmlEscape(rssUrl(origin))}" rel="self" type="application/rss+xml"/>
${items}
</channel>
</rss>`;
}

async function loadEntry(
  id: number,
  userId: number | null,
  reactionsOn: boolean,
  commentsOn: boolean,
  viewer: Viewer,
) {
  const row = await findEntry.get(id);
  if (!row) return undefined;
  const reactions = packReactions(await reactionsFor.all(id), userId, reactionsOn);
  return serializeEntry(
    row,
    reactions,
    commentsOn,
    await sectionsFor.all(id),
    await contributorsFor.all(id),
    await postLinksFor.all({ entry: id, ...viewerParams(viewer) }),
    viewer.staff,
  );
}

export const changelog = new Hono<AppEnv>()
  .use("*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  })
  .get("/rss", etag(), async (c) => {
    const flags = await changelogFlags();
    if (!flags.enabled) return c.text("Not found", 404);
    const origin = publicOrigin(c);
    const entries = await listFeedEntries.all();
    const sections = await sectionsForEntries.all({
      ids: JSON.stringify(entries.map((entry) => entry.id)),
    });
    const xml = feedXml(origin, entries, groupByEntry(sections));
    return c.body(xml, 200, {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "no-cache",
    });
  })

  .get("/", async (c) => {
    const flags = await changelogFlags();
    const user = c.get("user");
    const staff = Boolean(user?.staff && !user.suspended);
    const origin = publicOrigin(c);
    const meta = {
      enabled: flags.enabled,
      commentsEnabled: flags.comments,
      reactionsEnabled: flags.reactions,
      rssUrl: staff && flags.enabled ? rssUrl(origin) : null,
      subscriptions: flags.enabled && Boolean(emailOrigin(origin)) && (await emailEnabled()),
    };
    if (!flags.enabled && !staff) {
      return c.json({
        enabled: false,
        commentsEnabled: false,
        reactionsEnabled: false,
        rssUrl: null,
        subscriptions: false,
        entries: [],
      });
    }

    const rows = staff ? await listStaffEntries.all() : await listEntries.all();
    const reactions = flags.reactions ? await listReactions.all() : [];
    const byEntry = groupByEntry(reactions);
    const sections = groupByEntry(await listAllSections.all());
    const contributors = groupByEntry(await listAllContributors.all());
    const postLinks = groupByEntry(await listAllPostLinks.all(viewerParams(viewerOf(c))));
    return c.json({
      ...meta,
      entries: rows.map((row) =>
        serializeEntry(
          row,
          packReactions(byEntry.get(row.id) ?? [], user?.id ?? null, flags.reactions),
          flags.comments,
          sections.get(row.id) ?? [],
          contributors.get(row.id) ?? [],
          postLinks.get(row.id) ?? [],
          staff,
        ),
      ),
    });
  })

  .get("/people", requireTeam, async (c) => {
    const people = await listPeople.all();
    return c.json({
      people: people.map((person) => ({
        id: person.id,
        name: person.name,
        avatarUrl: person.avatar_url || null,
      })),
    });
  })

  .post(
    "/",
    requirePermission("manage_posts"),
    rateLimit(20, 60),
    vValidator("json", entryBody),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const input = c.req.valid("json");
      const { title, imageUrl: banner, contributorIds: credits } = input;
      const content = entryContent(input) ?? { html: "", markdown: "" };
      const now = Math.floor(Date.now() / 1000);
      let publishedAt: number | null;
      try {
        publishedAt = resolveChangelogPublication(
          { ...input, publicationStatus: input.publicationStatus ?? "published" },
          null,
          now,
        );
      } catch (error) {
        return c.json({ error: (error as Error).message }, 400);
      }
      const linked = await resolveLinkedPosts(input);
      if (linked === undefined) return c.json({ error: "That suggestion was not found." }, 400);
      const people = await resolveContributors(credits);
      if (!people) return c.json({ error: "One of those people is no longer here." }, 400);
      const created = await db.transaction(async () => {
        const row = await insertEntry.get(
          title,
          content.html,
          content.markdown,
          user.id,
          user.name,
          banner,
          publishedAt,
        );
        if (!row) return undefined;
        await writeExtras(row.id, people, linked ?? undefined);
        return row;
      });
      if (!created) return c.json({ error: "Could not save that update." }, 500);
      forgetPublishedUpdates();
      const flags = await changelogFlags();
      const entry = await loadEntry(
        created.id,
        user.id,
        flags.reactions,
        flags.comments,
        viewerOf(c),
      );
      if (!entry) return c.json({ error: "Could not save that update." }, 500);
      void announceChangelog(publicOrigin(c)).catch((error) =>
        console.error("Changelog announcements failed", error),
      );
      return c.json(entry, 201);
    },
  )

  .get("/:id", vValidator("param", idParam), async (c) => {
    const flags = await changelogFlags();
    const user = c.get("user");
    const staff = Boolean(user?.staff && !user.suspended);
    if (!flags.enabled && !staff) return c.json({ error: "Not found" }, 404);
    const { id } = c.req.valid("param");
    const entry = await loadEntry(
      id,
      user?.id ?? null,
      flags.reactions,
      flags.comments,
      viewerOf(c),
    );
    if (!entry || (!staff && entry.publicationStatus !== "published"))
      return c.json({ error: "Not found" }, 404);
    const comments = flags.comments
      ? (await listComments.all(id)).map((row) =>
          serializeComment(row, user ? { id: user.id, staff: moderates(user) } : null),
        )
      : [];
    return c.json({
      enabled: flags.enabled,
      commentsEnabled: flags.comments,
      reactionsEnabled: flags.reactions,
      rssUrl: staff && flags.enabled ? rssUrl(publicOrigin(c)) : null,
      ...entry,
      comments,
    });
  })

  .patch(
    "/:id",
    requirePermission("manage_posts"),
    vValidator("param", idParam),
    vValidator("json", entryPatch),
    async (c) => {
      const { id } = c.req.valid("param");
      const current = await findEntry.get(id);
      if (!current) return c.json({ error: "Not found" }, 404);
      const patch = c.req.valid("json");
      if (
        patch.title === undefined &&
        patch.body === undefined &&
        patch.markdown === undefined &&
        patch.postId === undefined &&
        patch.postIds === undefined &&
        patch.imageUrl === undefined &&
        patch.contributorIds === undefined &&
        patch.publicationStatus === undefined &&
        patch.publishAt === undefined
      ) {
        return c.json({ error: "Nothing to update." }, 400);
      }
      const linked = await resolveLinkedPosts(patch);
      if (linked === undefined) return c.json({ error: "That suggestion was not found." }, 400);
      const people =
        patch.contributorIds === undefined
          ? undefined
          : await resolveContributors(patch.contributorIds);
      if (patch.contributorIds !== undefined && !people) {
        return c.json({ error: "One of those people is no longer here." }, 400);
      }
      let publishedAt: number | null;
      try {
        publishedAt = resolveChangelogPublication(
          patch,
          current.published_at,
          Math.floor(Date.now() / 1000),
        );
      } catch (error) {
        return c.json({ error: (error as Error).message }, 400);
      }
      const title = patch.title ?? current.title;
      const banner = patch.imageUrl === undefined ? current.image_url : patch.imageUrl;
      const legacy = await sectionsFor.all(id);
      const content = entryContent(patch) ?? {
        html: entryBodyHtml(current.body, legacy),
        markdown: current.body_markdown,
      };
      await db.transaction(async () => {
        await updateEntry.run(title, content.html, content.markdown, banner, publishedAt, id);
        await writeExtras(id, people, linked ?? undefined);
      });
      forgetPublishedUpdates();
      const flags = await changelogFlags();
      const entry = await loadEntry(
        id,
        c.get("user")?.id ?? null,
        flags.reactions,
        flags.comments,
        viewerOf(c),
      );
      if (!entry) return c.json({ error: "Not found" }, 404);
      void refreshChangelog(id, publicOrigin(c))
        .then(() => announceChangelog(publicOrigin(c)))
        .catch((error) => console.error("Changelog announcements failed", error));
      return c.json(entry);
    },
  )

  .delete("/:id", requirePermission("manage_posts"), vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    if (!(await findEntry.get(id))) return c.json({ error: "Not found" }, 404);
    await deleteEntry.run(id);
    forgetPublishedUpdates();
    return c.json({ ok: true });
  })

  .post(
    "/:id/comments",
    requireUser,
    rateLimit(20, 60),
    vValidator("param", idParam),
    vValidator("json", commentBody),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
      const flags = await changelogFlags();
      if (!flags.enabled && !user.staff) return c.json({ error: "Not found" }, 404);
      if (!flags.comments) return c.json({ error: "Comments are turned off." }, 403);
      const { id } = c.req.valid("param");
      const target = await findEntry.get(id);
      if (
        !target ||
        changelogPublicationStatus(target.published_at, Math.floor(Date.now() / 1000)) !==
          "published"
      )
        return c.json({ error: "Not found" }, 404);
      const clean = cleanBody(c.req.valid("json").body);
      if (!clean) return c.json({ error: "Comment cannot be empty" }, 400);
      if ((await checkAutomod(c, "comments", [clean]))?.action === "block")
        return automodRefusal(c);
      const cooldown = await cooldownFor(c, "comment");
      const created = await db.transaction(async () => {
        const wait = await claimCooldown(cooldown);
        if (wait > 0) return { wait };
        return insertComment.get(id, user.id, user.name, clean, user.staff ? 1 : 0);
      });
      if (created && "wait" in created) return cooldownRefusal(c, "comment", created.wait);
      if (!created) return c.json({ error: "Could not post that comment." }, 500);
      const row = await findComment.get(created.id, id);
      if (!row) return c.json({ error: "Could not post that comment." }, 500);
      const entry = await findEntry.get(id);
      if (entry) {
        void notifyMentions({
          html: clean,
          origin: publicOrigin(c),
          path: `/changelog/${id}`,
          commentId: row.id,
          title: entry.title,
          authorName: user.name,
          authorId: user.id,
          authorStaff: user.staff,
        });
      }
      return c.json(serializeComment(row, { id: user.id, staff: moderates(user) }), 201);
    },
  )

  .delete("/:id/comments/:commentId", requireUser, vValidator("param", commentParam), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
    const flags = await changelogFlags();
    if (!flags.enabled && !user.staff) return c.json({ error: "Not found" }, 404);
    if (!flags.comments) return c.json({ error: "Comments are turned off." }, 403);
    const { id, commentId } = c.req.valid("param");
    const target = await findEntry.get(id);
    if (
      !target ||
      (!user.staff &&
        changelogPublicationStatus(target.published_at, Math.floor(Date.now() / 1000)) !==
          "published")
    )
      return c.json({ error: "Not found" }, 404);
    const row = await findComment.get(commentId, id);
    if (!row) return c.json({ error: "Not found" }, 404);
    if (!moderates(user) && row.author_id !== user.id) return c.json({ error: "Forbidden" }, 403);
    if (row.author_id !== user.id) {
      const stale = await optionalStepUpError(c, "delete_comment");
      if (stale) return stale;
    }
    await deleteComment.run(commentId, id);
    return c.json({ ok: true });
  })

  .post(
    "/:id/reactions",
    requireUser,
    rateLimit(60, 60),
    vValidator("param", idParam),
    vValidator("json", reactionBody),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
      const flags = await changelogFlags();
      if (!flags.enabled && !user.staff) return c.json({ error: "Not found" }, 404);
      if (!flags.reactions) return c.json({ error: "Reactions are turned off." }, 403);
      const { id } = c.req.valid("param");
      const target = await findEntry.get(id);
      if (
        !target ||
        changelogPublicationStatus(target.published_at, Math.floor(Date.now() / 1000)) !==
          "published"
      )
        return c.json({ error: "Not found" }, 404);
      const { reaction } = c.req.valid("json");
      const removed = await removeReaction.get(id, user.id, reaction);
      if (!removed) await addReaction.run(id, user.id, reaction);
      return c.json({
        reactions: packReactions(await reactionsFor.all(id), user.id, true),
      });
    },
  );
