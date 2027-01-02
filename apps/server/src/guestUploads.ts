import { unlinkSync } from "node:fs";
import { join } from "node:path";
import { db } from "./db";
import { uploadsDir } from "./uploadsDir";

export const GUEST_UPLOAD_QUOTA = 200_000_000;
const MIN_COUNTED_BYTES = 100_000;
const KEEP_SECONDS = 24 * 60 * 60;

const lockQuota = db.query("SELECT pg_advisory_xact_lock(hashtext('usercue:guest-uploads'))");
const pendingBytes = db.query<{ total: string }>(
  "SELECT COALESCE(SUM(bytes), 0) AS total FROM guest_uploads",
);
const insertUpload = db.query(
  "INSERT INTO guest_uploads (name, bytes, created_at) VALUES (?, ?, ?)",
);
const removeUpload = db.query("DELETE FROM guest_uploads WHERE name = ?");
const oldUploads = db.query<{ name: string }>(
  "SELECT name FROM guest_uploads WHERE created_at < ?",
);
const textColumns = db.query<{ table_name: string; column_name: string }>(
  `SELECT c.table_name, c.column_name FROM information_schema.columns c
   JOIN information_schema.tables t USING (table_schema, table_name)
   WHERE c.table_schema = current_schema() AND t.table_type = 'BASE TABLE'
     AND c.data_type IN ('text', 'character varying', 'json', 'jsonb')
     AND c.table_name <> 'guest_uploads'`,
);

const now = () => Math.floor(Date.now() / 1000);
const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`;

// Small files count as more than their size, which also caps how many can wait.
export function reserveGuestUpload(name: string, size: number): Promise<boolean> {
  const bytes = Math.max(size, MIN_COUNTED_BYTES);
  return db.transaction(async () => {
    await lockQuota.run();
    const used = Number((await pendingBytes.get())?.total ?? 0);
    if (used + bytes > GUEST_UPLOAD_QUOTA) return false;
    await insertUpload.run(name, bytes, now());
    return true;
  });
}

export async function sweepGuestUploads() {
  const old = (await oldUploads.all(now() - KEEP_SECONDS)).map((row) => row.name);
  if (!old.length) return;
  const unused = new Set(old);
  // Every text column is searched, so a new place for images can't lose files.
  for (const { table_name, column_name } of await textColumns.all()) {
    const used = await db
      .query<{ name: string }>(
        `SELECT n.name FROM jsonb_array_elements_text(?::text::jsonb) AS n(name)
         WHERE EXISTS (SELECT 1 FROM ${quote(table_name)}
           WHERE strpos(${quote(column_name)}::text, n.name) > 0)`,
      )
      .all(JSON.stringify([...unused]));
    for (const { name } of used) unused.delete(name);
  }
  for (const name of old) {
    if (unused.has(name)) {
      try {
        unlinkSync(join(uploadsDir(), name));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          console.error(error);
          continue;
        }
      }
    }
    await removeUpload.run(name);
  }
}
