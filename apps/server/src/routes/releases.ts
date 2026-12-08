import { vValidator } from "@hono/valibot-validator";
import { RELEASE_LIMITS } from "@usercue/shared";
import { type Context, Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requirePermission } from "../middleware";
import { hasPermission } from "../roles";
import { postVisibleSql, viewerOf, viewerParams } from "../visibility";
import { changelogFlags } from "../workspace";

interface ReleaseRow {
  id: number;
  name: string;
  description: string;
  target_date: string | null;
  released_at: number | null;
  changelog_entry_id: number | null;
  changelog_title: string | null;
  changelog_public: boolean;
}

interface ReleasePostRow {
  release_id: number;
  id: number;
  title: string;
  status: string;
}

const RELEASE_SELECT = `
  SELECT r.id, r.name, r.description, to_char(r.target_date, 'YYYY-MM-DD') AS target_date,
         r.released_at, r.changelog_entry_id, e.title AS changelog_title,
         COALESCE(e.published_at IS NOT NULL
           AND e.published_at <= FLOOR(EXTRACT(EPOCH FROM NOW()))::BIGINT, false) AS changelog_public
  FROM releases r LEFT JOIN changelog_entries e ON e.id = r.changelog_entry_id`;

const listRows = db.query<ReleaseRow>(
  `${RELEASE_SELECT}
   ORDER BY (r.released_at IS NOT NULL),
     CASE WHEN r.released_at IS NULL THEN r.target_date END NULLS LAST,
     r.released_at DESC, r.id`,
);
const findRow = db.query<ReleaseRow>(`${RELEASE_SELECT} WHERE r.id = ?`);
const countRows = db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM releases");
const insertRow = db.query<{ id: number }>(
  `INSERT INTO releases (name, description, target_date, released_at, changelog_entry_id)
   VALUES (?, ?, ?::date, ?, ?) RETURNING id`,
);
const updateRow = db.query<{ id: number }>(
  `UPDATE releases SET name = ?, description = ?, target_date = ?::date,
     released_at = ?, changelog_entry_id = ?
   WHERE id = ? RETURNING id`,
);
const deleteRow = db.query<{ id: number }>("DELETE FROM releases WHERE id = ? RETURNING id");
const entryExists = db.query<{ id: number }>("SELECT id FROM changelog_entries WHERE id = ?");
const releasePosts = db.query<ReleasePostRow>(
  `SELECT p.release_id, p.id, p.title, p.status FROM posts p JOIN boards b ON b.id = p.board_id
   WHERE p.release_id IS NOT NULL AND ${postVisibleSql("p", "b")}
   ORDER BY p.release_id, p.vote_count DESC, p.id`,
);
const postRelease = db.query<ReleaseRow>(
  `${RELEASE_SELECT} JOIN posts p ON p.release_id = r.id WHERE p.id = ?`,
);
const lockPost = db.query<{ id: number; title: string }>(
  "SELECT id, title FROM posts WHERE id = ? FOR UPDATE",
);
const setPostRelease = db.query("UPDATE posts SET release_id = ? WHERE id = ?");
const countReleasePosts = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM posts WHERE release_id = ?",
);
const readPage = db.query<{ releases_page: number }>(
  "SELECT releases_page FROM workspace WHERE id = 1",
);
const writePage = db.query("UPDATE workspace SET releases_page = ? WHERE id = 1");

export async function releasesPageEnabled() {
  return (await readPage.get())?.releases_page === 1;
}

const canPlan = (c: Context<AppEnv>) => {
  const user = c.get("user");
  return Boolean(
    user &&
      !user.suspended &&
      (hasPermission(user.permissions, "manage_posts") ||
        hasPermission(user.permissions, "change_post_status")),
  );
};

function serialize(row: ReleaseRow, staff: boolean, changelogOn: boolean) {
  const showEntry = row.changelog_entry_id !== null && row.changelog_title !== null;
  const publicEntry = showEntry && row.changelog_public && changelogOn;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    targetDate: row.target_date,
    releasedAt: row.released_at,
    changelog:
      showEntry && (staff || publicEntry)
        ? { id: row.changelog_entry_id as number, title: row.changelog_title as string }
        : null,
  };
}

const releaseBody = v.object({
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(RELEASE_LIMITS.name)),
  description: v.optional(
    v.pipe(v.string(), v.trim(), v.maxLength(RELEASE_LIMITS.description)),
    "",
  ),
  targetDate: v.optional(v.nullable(v.pipe(v.string(), v.isoDate())), null),
  released: v.optional(v.boolean(), false),
  changelogId: v.optional(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1))), null),
});
const idParam = v.object({ id: v.pipe(v.string(), v.regex(/^\d{1,9}$/), v.transform(Number)) });

async function timeline(c: Context<AppEnv>) {
  const viewer = viewerOf(c);
  const staff = canPlan(c);
  const changelogOn = (await changelogFlags()).enabled;
  const [rows, posts] = await Promise.all([listRows.all(), releasePosts.all(viewerParams(viewer))]);
  return rows.map((row) => {
    const own = posts.filter((post) => post.release_id === row.id);
    return {
      ...serialize(row, staff, changelogOn),
      posts: own
        .slice(0, RELEASE_LIMITS.posts)
        .map(({ id, title, status }) => ({ id, title, status })),
      postCount: own.length,
    };
  });
}

export const releases = new Hono<AppEnv>()
  .get("/", async (c) => {
    const enabled = await releasesPageEnabled();
    if (!enabled && !canPlan(c)) return c.json({ error: "Not found" }, 404);
    return c.json({ enabled, releases: await timeline(c) });
  })

  .put(
    "/settings",
    requirePermission("manage_posts"),
    vValidator("json", v.object({ enabled: v.boolean() })),
    async (c) => {
      const { enabled } = c.req.valid("json");
      await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
      await writePage.run(enabled ? 1 : 0);
      await recordAudit(
        c,
        "settings.updated",
        enabled ? "Turned on the releases page" : "Turned off the releases page",
      );
      return c.json({ enabled, releases: await timeline(c) });
    },
  )

  .post("/", requirePermission("manage_posts"), vValidator("json", releaseBody), async (c) => {
    const body = c.req.valid("json");
    if (((await countRows.get())?.n ?? 0) >= RELEASE_LIMITS.releases) {
      return c.json({ error: `You can have up to ${RELEASE_LIMITS.releases} releases.` }, 400);
    }
    if (body.changelogId && !(await entryExists.get(body.changelogId))) {
      return c.json({ error: "Changelog update not found" }, 400);
    }
    const row = await insertRow.get(
      body.name,
      body.description,
      body.targetDate,
      body.released ? Math.floor(Date.now() / 1000) : null,
      body.changelogId,
    );
    await recordAudit(c, "settings.updated", `Added the ${body.name} release`);
    const saved = row ? await findRow.get(row.id) : null;
    return c.json(saved ? serialize(saved, true, true) : null, 201);
  })

  .patch(
    "/:id",
    requirePermission("manage_posts"),
    vValidator("param", idParam),
    vValidator("json", releaseBody),
    async (c) => {
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      const before = await findRow.get(id);
      if (!before) return c.json({ error: "Release not found" }, 404);
      if (body.changelogId && !(await entryExists.get(body.changelogId))) {
        return c.json({ error: "Changelog update not found" }, 400);
      }
      const releasedAt = body.released
        ? (before.released_at ?? Math.floor(Date.now() / 1000))
        : null;
      await updateRow.run(
        body.name,
        body.description,
        body.targetDate,
        releasedAt,
        body.changelogId,
        id,
      );
      await recordAudit(c, "settings.updated", `Changed the ${body.name} release`);
      const saved = await findRow.get(id);
      return c.json(saved ? serialize(saved, true, true) : null);
    },
  )

  .delete("/:id", requirePermission("manage_posts"), vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const before = await findRow.get(id);
    if (!before || !(await deleteRow.get(id))) return c.json({ error: "Release not found" }, 404);
    await recordAudit(c, "settings.updated", `Deleted the ${before.name} release`);
    return c.json({ ok: true });
  });

export const postReleases = new Hono<AppEnv>()
  .get("/:id/release", vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const staff = canPlan(c);
    if (!staff && !(await releasesPageEnabled())) return c.json({ release: null });
    const row = await postRelease.get(id);
    if (!row) return c.json({ release: null });
    return c.json({ release: serialize(row, staff, (await changelogFlags()).enabled) });
  })

  .put(
    "/:id/release",
    requirePermission("change_post_status"),
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({ releaseId: v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1))) }),
    ),
    async (c) => {
      const { id } = c.req.valid("param");
      const { releaseId } = c.req.valid("json");
      const release = releaseId ? await findRow.get(releaseId) : null;
      if (releaseId && !release) return c.json({ error: "Release not found" }, 400);
      if (release && ((await countReleasePosts.get(release.id))?.n ?? 0) >= 500) {
        return c.json({ error: "That release is full." }, 400);
      }
      const post = await db.transaction(async () => {
        const locked = await lockPost.get(id);
        if (locked) await setPostRelease.run(releaseId, id);
        return locked;
      });
      if (!post) return c.json({ error: "Post not found" }, 404);
      await recordAudit(
        c,
        "post.release",
        release
          ? `Planned “${post.title}” for ${release.name}`
          : `Removed “${post.title}” from its release`,
      );
      return c.json({ release: release ? serialize(release, true, true) : null });
    },
  );
