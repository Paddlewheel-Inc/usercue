import { isEmptyHtml, LIMITS, STAFF_PAGE_LIMITS, sanitizeHtml } from "@usercue/shared";
import { type Context, Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { type AppEnv, requirePermission, requireTeam } from "../middleware";
import { hasPermission } from "../roles";
import { publicName } from "../text";
import { vValidator } from "../validator";
import { userStaffSql } from "../visibility";
import { setStaffPageEnabled, staffPageEnabled } from "../workspace";

const id = v.pipe(v.number(), v.integer(), v.minValue(1));
const ids = v.pipe(v.array(id), v.minLength(1), v.maxLength(500));
const groupId = v.nullable(id);
const groupName = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1),
  v.maxLength(STAFF_PAGE_LIMITS.groupName),
);
const title = v.pipe(v.string(), v.trim(), v.maxLength(STAFF_PAGE_LIMITS.title));
const bio = v.pipe(v.string(), v.trim(), v.maxLength(LIMITS.body));
const photoUrl = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(200),
  v.check(
    (value) => !value || /^\/api\/uploads\/[A-Za-z0-9_-]+\.(jpg|png|gif|svg)$/.test(value),
    "Use an uploaded image.",
  ),
);
const idParam = v.object({
  id: v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1)),
});

interface GroupRow {
  id: number;
  name: string;
}

interface EntryRow {
  id: number;
  user_id: number;
  group_id: number | null;
  title: string;
  bio: string;
  photo_url: string;
  name: string;
  avatar_url: string | null;
  suspended: number;
  team: boolean;
}

interface MemberRow {
  id: number;
  name: string;
  avatar_url: string | null;
}

const isTeamSql = userStaffSql("u.id");
const entrySelect = `SELECT e.id, e.user_id, e.group_id, e.title, e.bio, e.photo_url,
     u.name, u.avatar_url, u.suspended, ${isTeamSql} AS team
   FROM staff_page_entries e
   JOIN users u ON u.id = e.user_id`;

const listGroups = db.query<GroupRow>(
  "SELECT id, name FROM staff_page_groups ORDER BY position, id",
);
const findGroup = db.query<GroupRow>("SELECT id, name FROM staff_page_groups WHERE id = ?");
const countGroups = db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM staff_page_groups");
const insertGroup = db.query(
  `INSERT INTO staff_page_groups (name, position)
   VALUES (?, (SELECT COALESCE(MAX(position), -1) + 1 FROM staff_page_groups))`,
);
const renameGroup = db.query("UPDATE staff_page_groups SET name = ? WHERE id = ?");
const setGroupPosition = db.query("UPDATE staff_page_groups SET position = ? WHERE id = ?");
const deleteGroup = db.query("DELETE FROM staff_page_groups WHERE id = ?");

const listEntries = db.query<EntryRow>(`${entrySelect} ORDER BY e.position, e.id`);
const findEntry = db.query<EntryRow>(`${entrySelect} WHERE e.id = ?`);
const findProfileEntry = db.query<EntryRow>(`${entrySelect} WHERE e.user_id = ?`);
const findEntryByUser = db.query<{ id: number }>(
  "SELECT id FROM staff_page_entries WHERE user_id = ?",
);
const listMembers = db.query<MemberRow>(
  `SELECT u.id, u.name, u.avatar_url FROM users u
   WHERE u.suspended = 0 AND u.kind = 'person' AND ${isTeamSql}
   ORDER BY LOWER(u.name), u.id`,
);
const nextPosition = db.query<{ n: number }>(
  `SELECT COALESCE(MAX(position), -1) + 1 AS n FROM staff_page_entries
   WHERE group_id IS NOT DISTINCT FROM ?::int`,
);
const insertEntry = db.query(
  `INSERT INTO staff_page_entries (user_id, group_id, title, bio, photo_url, position)
   VALUES (?, ?, ?, ?, ?, ?)`,
);
const updateEntry = db.query(
  `UPDATE staff_page_entries
   SET group_id = ?, title = ?, bio = ?, photo_url = ?, position = COALESCE(?::int, position)
   WHERE id = ?`,
);
const updateBio = db.query("UPDATE staff_page_entries SET bio = ? WHERE id = ?");
const setEntryPosition = db.query("UPDATE staff_page_entries SET position = ? WHERE id = ?");
const deleteEntry = db.query("DELETE FROM staff_page_entries WHERE id = ?");

const cleanBio = (html: string) => {
  const clean = sanitizeHtml(html);
  return isEmptyHtml(clean) ? "" : clean;
};

const hiddenReason = (row: EntryRow) =>
  row.suspended === 1 ? "Suspended" : row.team ? null : "No team access";

export async function profileEntry(userId: number) {
  const row = await findProfileEntry.get(userId);
  if (!row || hiddenReason(row) || !(await staffPageEnabled())) return null;
  return { title: row.title, bio: row.bio };
}

const serializeEntry = (row: EntryRow) => ({
  id: row.id,
  groupId: row.group_id,
  name: publicName(row.name),
  title: row.title,
  bio: row.bio,
  photoUrl: row.photo_url || row.avatar_url || null,
});

const serializeManaged = (row: EntryRow) => ({
  ...serializeEntry(row),
  name: row.name,
  userId: row.user_id,
  customPhotoUrl: row.photo_url || null,
  hidden: hiddenReason(row),
});

async function managePayload() {
  return {
    enabled: await staffPageEnabled(),
    groups: await listGroups.all(),
    entries: (await listEntries.all()).map(serializeManaged),
    members: (await listMembers.all()).map((row) => ({
      id: row.id,
      name: row.name,
      avatarUrl: row.avatar_url || null,
    })),
  };
}

const canEdit = (c: Context<AppEnv>) => {
  const user = c.get("user");
  return Boolean(
    user &&
      !user.suspended &&
      hasPermission(user.permissions, "dashboard") &&
      hasPermission(user.permissions, "manage_staff_page"),
  );
};

const canManage = requirePermission("manage_staff_page");

const isCompleteOrder = (next: number[], current: { id: number }[]) => {
  const known = new Set(current.map((row) => row.id));
  return (
    next.length === current.length &&
    new Set(next).size === next.length &&
    next.every((item) => known.has(item))
  );
};

export const staffPage = new Hono<AppEnv>()
  .get("/", async (c) => {
    const enabled = await staffPageEnabled();
    const user = c.get("user");
    const entries = (await listEntries.all()).filter((row) => !hiddenReason(row));
    const listed = entries.some((row) => row.user_id === user?.id);
    if (!enabled && !listed && !canEdit(c)) return c.json({ error: "Staff page not found" }, 404);
    const groups = (await listGroups.all()).filter((group) =>
      entries.some((row) => row.group_id === group.id),
    );
    return c.json({
      enabled,
      groups,
      entries: entries.map((row) => ({ ...serializeEntry(row), mine: row.user_id === user?.id })),
    });
  })

  .get("/manage", requireTeam, canManage, async (c) => c.json(await managePayload()))

  .put(
    "/settings",
    requireTeam,
    canManage,
    vValidator("json", v.object({ enabled: v.boolean() })),
    async (c) => {
      const { enabled } = c.req.valid("json");
      await setStaffPageEnabled(enabled);
      await recordAudit(c, "staff_page.updated", `Turned the staff page ${enabled ? "on" : "off"}`);
      return c.json(await managePayload());
    },
  )

  .post(
    "/groups",
    requireTeam,
    canManage,
    vValidator("json", v.object({ name: groupName })),
    async (c) => {
      const { name } = c.req.valid("json");
      if (((await countGroups.get())?.n ?? 0) >= STAFF_PAGE_LIMITS.groups) {
        return c.json({ error: `You can have up to ${STAFF_PAGE_LIMITS.groups} groups.` }, 400);
      }
      await insertGroup.run(name);
      await recordAudit(c, "staff_page.group_created", `Added staff page group “${name}”`);
      return c.json(await managePayload(), 201);
    },
  )

  .patch(
    "/groups/order",
    requireTeam,
    canManage,
    vValidator("json", v.object({ ids })),
    async (c) => {
      const input = c.req.valid("json");
      if (!isCompleteOrder(input.ids, await listGroups.all())) {
        return c.json({ error: "Send every group in the new order." }, 400);
      }
      await db.transaction(async () => {
        for (const [position, item] of input.ids.entries()) {
          await setGroupPosition.run(position, item);
        }
      });
      return c.json(await managePayload());
    },
  )

  .patch(
    "/groups/:id",
    requireTeam,
    canManage,
    vValidator("param", idParam),
    vValidator("json", v.object({ name: groupName })),
    async (c) => {
      const { id } = c.req.valid("param");
      const { name } = c.req.valid("json");
      if (!(await findGroup.get(id))) return c.json({ error: "Group not found" }, 404);
      await renameGroup.run(name, id);
      await recordAudit(c, "staff_page.group_updated", `Renamed staff page group to “${name}”`);
      return c.json(await managePayload());
    },
  )

  .delete("/groups/:id", requireTeam, canManage, vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const current = await findGroup.get(id);
    if (!current) return c.json({ error: "Group not found" }, 404);
    await deleteGroup.run(id);
    await recordAudit(c, "staff_page.group_deleted", `Removed staff page group “${current.name}”`);
    return c.json(await managePayload());
  })

  .post(
    "/entries",
    requireTeam,
    canManage,
    vValidator(
      "json",
      v.object({
        userId: id,
        groupId: v.optional(groupId, null),
        title: v.optional(title, ""),
        bio: v.optional(bio, ""),
        photoUrl: v.optional(photoUrl, ""),
      }),
    ),
    async (c) => {
      const input = c.req.valid("json");
      const member = (await listMembers.all()).find((row) => row.id === input.userId);
      if (!member) return c.json({ error: "Team member not found" }, 404);
      if (await findEntryByUser.get(input.userId)) {
        return c.json({ error: "That person is already on the staff page." }, 409);
      }
      if (input.groupId !== null && !(await findGroup.get(input.groupId))) {
        return c.json({ error: "Group not found" }, 404);
      }
      const position = (await nextPosition.get(input.groupId))?.n ?? 0;
      await insertEntry.run(
        input.userId,
        input.groupId,
        input.title,
        cleanBio(input.bio),
        input.photoUrl,
        position,
      );
      await recordAudit(c, "staff_page.entry_created", `Added ${member.name} to the staff page`);
      return c.json(await managePayload(), 201);
    },
  )

  .patch(
    "/entries/order",
    requireTeam,
    canManage,
    vValidator("json", v.object({ groupId, ids })),
    async (c) => {
      const input = c.req.valid("json");
      const current = (await listEntries.all()).filter((row) => row.group_id === input.groupId);
      if (!isCompleteOrder(input.ids, current)) {
        return c.json({ error: "Send everyone in the group in the new order." }, 400);
      }
      await db.transaction(async () => {
        for (const [position, item] of input.ids.entries()) {
          await setEntryPosition.run(position, item);
        }
      });
      return c.json(await managePayload());
    },
  )

  .patch(
    "/entries/:id",
    requireTeam,
    canManage,
    vValidator("param", idParam),
    vValidator(
      "json",
      v.object({
        groupId: v.optional(groupId),
        title: v.optional(title),
        bio: v.optional(bio),
        photoUrl: v.optional(photoUrl),
      }),
    ),
    async (c) => {
      const { id } = c.req.valid("param");
      const patch = c.req.valid("json");
      const current = await findEntry.get(id);
      if (!current) return c.json({ error: "Entry not found" }, 404);
      const group = patch.groupId === undefined ? current.group_id : patch.groupId;
      if (group !== null && !(await findGroup.get(group))) {
        return c.json({ error: "Group not found" }, 404);
      }
      const position =
        group === current.group_id ? null : ((await nextPosition.get(group))?.n ?? 0);
      await updateEntry.run(
        group,
        patch.title ?? current.title,
        patch.bio === undefined ? current.bio : cleanBio(patch.bio),
        patch.photoUrl ?? current.photo_url,
        position,
        id,
      );
      await recordAudit(c, "staff_page.entry_updated", `Updated ${current.name} on the staff page`);
      return c.json(await managePayload());
    },
  )

  .patch(
    "/entries/:id/bio",
    requireTeam,
    vValidator("param", idParam),
    vValidator("json", v.object({ bio })),
    async (c) => {
      const { id } = c.req.valid("param");
      const input = c.req.valid("json");
      const current = await findEntry.get(id);
      if (!current) return c.json({ error: "Entry not found" }, 404);
      if (current.user_id !== c.get("user")?.id) return c.json({ error: "Forbidden" }, 403);
      await updateBio.run(cleanBio(input.bio), id);
      await recordAudit(c, "staff_page.bio_updated", `${current.name} updated their staff bio`);
      return c.json({ ok: true });
    },
  )

  .delete("/entries/:id", requireTeam, canManage, vValidator("param", idParam), async (c) => {
    const { id } = c.req.valid("param");
    const current = await findEntry.get(id);
    if (!current) return c.json({ error: "Entry not found" }, 404);
    await deleteEntry.run(id);
    await recordAudit(c, "staff_page.entry_deleted", `Removed ${current.name} from the staff page`);
    return c.json(await managePayload());
  });
