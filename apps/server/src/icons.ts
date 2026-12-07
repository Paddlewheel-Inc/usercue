import { join } from "node:path";
import { CUSTOM_ICON_LIMITS, isBuiltinIcon, isCustomIconUrl } from "@usercue/shared";
import { db } from "./db";
import { uploadsDir } from "./routes/uploads";

export interface CustomIconRow {
  id: number;
  name: string;
  url: string;
  created_at: number;
}

const list = db.query<CustomIconRow>(
  "SELECT id, name, url, created_at FROM custom_icons ORDER BY id",
);
const count = db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM custom_icons");
const findByUrl = db.query<{ id: number }>("SELECT id FROM custom_icons WHERE url = ?");
const insert = db.query<CustomIconRow>(
  `INSERT INTO custom_icons (name, url, created_by) VALUES (?, ?, ?)
   ON CONFLICT (url) DO NOTHING
   RETURNING id, name, url, created_at`,
);
const remove = db.query<{ url: string }>("DELETE FROM custom_icons WHERE id = ? RETURNING url");
const resetStatuses = db.query("UPDATE workflow_statuses SET icon = 'default' WHERE icon = ?");
const resetBoards = db.query("UPDATE boards SET icon = '' WHERE icon = ?");
const resetRoles = db.query("UPDATE roles SET icon_url = '' WHERE icon_url = ?");
const resetLinks = db.query("UPDATE site_links SET icon = '' WHERE icon = ?");
const setBoard = db.query<{ id: number; slug: string; name: string; icon: string }>(
  "UPDATE boards SET icon = ? WHERE slug = ? RETURNING id, slug, name, icon",
);

export function serializeIcon(row: CustomIconRow) {
  return { id: row.id, name: row.name, url: row.url, createdAt: row.created_at };
}

export async function listCustomIcons() {
  return (await list.all()).map(serializeIcon);
}

export function rasterKind(bytes: Uint8Array): "png" | "jpg" | "gif" | null {
  const starts = (...values: number[]) => values.every((value, index) => bytes[index] === value);
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (starts(0xff, 0xd8, 0xff)) return "jpg";
  if (starts(0x47, 0x49, 0x46, 0x38)) return "gif";
  return null;
}

export async function checkIconFile(url: string): Promise<string | null> {
  if (!isCustomIconUrl(url)) return "Upload a PNG, JPEG, or GIF image. SVG icons are not allowed.";
  const file = Bun.file(join(uploadsDir(), url.slice("/api/uploads/".length)));
  if (!(await file.exists())) return "That image could not be found. Upload it again.";
  if (file.size > CUSTOM_ICON_LIMITS.bytes) {
    return `Icons can be up to ${CUSTOM_ICON_LIMITS.bytes / 1000} KB.`;
  }
  const kind = rasterKind(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  const ext = url.split(".").pop();
  if (!kind || kind !== ext) return "That file is not a valid PNG, JPEG, or GIF image.";
  return null;
}

export async function addCustomIcon(
  name: string,
  url: string,
  userId: number | null,
): Promise<{ error: string; status: 400 | 409 } | { icon: ReturnType<typeof serializeIcon> }> {
  const problem = await checkIconFile(url);
  if (problem) return { error: problem, status: 400 };
  return db.transaction(async () => {
    await db.query("LOCK TABLE custom_icons IN SHARE ROW EXCLUSIVE MODE").run();
    if (((await count.get())?.n ?? 0) >= CUSTOM_ICON_LIMITS.count) {
      return {
        error: `You can keep up to ${CUSTOM_ICON_LIMITS.count} icons. Delete one to add another.`,
        status: 409 as const,
      };
    }
    const row = await insert.get(name, url, userId);
    if (!row) return { error: "That icon is already in the library.", status: 409 as const };
    return { icon: serializeIcon(row) };
  });
}

export async function deleteCustomIcon(id: number): Promise<boolean> {
  return db.transaction(async () => {
    const row = await remove.get(id);
    if (!row) return false;
    await resetStatuses.run(row.url);
    await resetBoards.run(row.url);
    await resetRoles.run(row.url);
    await resetLinks.run(row.url);
    return true;
  });
}

export async function iconChoiceError(value: string, allowNone: boolean): Promise<string | null> {
  if (value === "" && allowNone) return null;
  if (isBuiltinIcon(value)) return null;
  if (isCustomIconUrl(value) && (await findByUrl.get(value))) return null;
  return "Pick a built-in icon or one from the icon library.";
}

// roles show an uploaded icon or none
export async function roleIconError(value: string): Promise<string | null> {
  if (value === "") return null;
  if (isCustomIconUrl(value) && (await findByUrl.get(value))) return null;
  return "Pick an icon from the icon library.";
}

export async function setBoardIcon(slug: string, icon: string) {
  return (await setBoard.get(icon, slug)) ?? null;
}
