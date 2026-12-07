import type { LinkPlacement } from "@usercue/shared";
import { db } from "./db";

export interface SiteLinkRow {
  id: number;
  label: string;
  url: string;
  icon: string;
  placement: LinkPlacement;
  position: number;
}

const columns = "id, label, url, icon, placement, position";
const listAll = db.query<SiteLinkRow>(`SELECT ${columns} FROM site_links ORDER BY position, id`);
const listPublic = db.query<SiteLinkRow>(
  `SELECT ${columns} FROM site_links WHERE placement = 'public' ORDER BY position, id`,
);
const count = db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM site_links");
const insert = db.query<SiteLinkRow>(
  `INSERT INTO site_links (label, url, icon, placement, position)
   VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM site_links))
   RETURNING ${columns}`,
);
const find = db.query<SiteLinkRow>(`SELECT ${columns} FROM site_links WHERE id = ?`);
const update = db.query<SiteLinkRow>(
  `UPDATE site_links SET label = ?, url = ?, icon = ?, placement = ? WHERE id = ? RETURNING ${columns}`,
);
const remove = db.query<{ id: number }>("DELETE FROM site_links WHERE id = ? RETURNING id");
const move = db.query("UPDATE site_links SET position = ? WHERE id = ?");

export function serializeLink(row: SiteLinkRow) {
  return {
    id: row.id,
    label: row.label,
    url: row.url,
    icon: row.icon,
    placement: row.placement === "staff" ? ("staff" as const) : ("public" as const),
  };
}

export async function visibleLinks(staff: boolean) {
  return (await (staff ? listAll : listPublic).all()).map(serializeLink);
}

export async function allLinks() {
  return (await listAll.all()).map(serializeLink);
}

export async function createLink(
  fields: { label: string; url: string; icon: string; placement: LinkPlacement },
  max: number,
) {
  return db.transaction(async () => {
    await db.query("LOCK TABLE site_links IN SHARE ROW EXCLUSIVE MODE").run();
    if (((await count.get())?.n ?? 0) >= max) return null;
    const row = await insert.get(fields.label, fields.url, fields.icon, fields.placement);
    return row ? serializeLink(row) : null;
  });
}

export async function findLink(id: number) {
  return (await find.get(id)) ?? null;
}

export async function updateLink(
  id: number,
  fields: { label: string; url: string; icon: string; placement: LinkPlacement },
) {
  const row = await update.get(fields.label, fields.url, fields.icon, fields.placement, id);
  return row ? serializeLink(row) : null;
}

export async function deleteLink(id: number) {
  return Boolean(await remove.get(id));
}

export async function reorderLinks(ids: number[]) {
  const existing = (await listAll.all()).map((row) => row.id);
  if (ids.length !== existing.length || !existing.every((id) => ids.includes(id))) return false;
  await db.transaction(async () => {
    for (const [index, id] of ids.entries()) await move.run(index + 1, id);
  });
  return true;
}
