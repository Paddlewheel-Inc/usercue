import { randomUUID } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { db } from "./db";
import { env } from "./env";
import { uploadsDir } from "./routes/uploads";
import type { ZipSource } from "./zip";

export const UPLOAD_NAME = /^[A-Za-z0-9_-]{1,100}\.[a-z0-9]{2,5}$/;
const work = join(env.dataDir, "restore-pending");
const marker = join(work, ".usercue-restore");
const journal = join(work, "active.json");
const old = join(work, "old");
const staged = join(work, "new");

interface Journal {
  id: string;
  entries: { name: string; existed: boolean }[];
}

export async function recoverRestore() {
  if (!existsSync(marker)) return;
  if (existsSync(journal)) {
    const { id, entries }: Journal = JSON.parse(readFileSync(journal, "utf8"));
    const row = await db
      .query<{ restore_id: string }>("SELECT restore_id FROM workspace WHERE id=1")
      .get();
    if (!row) throw new Error("Cannot check the last restore.");
    if (row.restore_id !== id) {
      for (const { name, existed } of entries) {
        const target = join(uploadsDir(), name);
        if (!existed) rmSync(target, { force: true });
        else if (existsSync(join(old, name))) renameSync(join(old, name), target);
      }
    }
    rmSync(journal);
  }
  rmSync(work, { recursive: true, force: true });
}

export async function stageUploads(files: ZipSource[]) {
  const names = new Set<string>();
  if (files.length) {
    mkdirSync(uploadsDir(), { recursive: true });
    mkdirSync(work);
    writeFileSync(marker, "");
    mkdirSync(staged);
    mkdirSync(old);
  }
  for (const file of files) {
    const name = file.name.startsWith("uploads/") ? file.name.slice("uploads/".length) : "";
    if (!UPLOAD_NAME.test(name)) continue;
    const path = join(staged, name);
    if (file.saveTo) await file.saveTo(path);
    else writeFileSync(path, await file.read());
    names.add(name);
  }
  return async () => {
    if (!names.size) return 0;
    const id = randomUUID();
    const entries = Array.from(names, (name) => {
      const target = join(uploadsDir(), name);
      const existed = existsSync(target);
      if (existed) linkSync(target, join(old, name));
      return { name, existed };
    });
    const prepared = join(work, "prepared.json");
    writeFileSync(prepared, JSON.stringify({ id, entries }));
    renameSync(prepared, journal);
    for (const name of names) renameSync(join(staged, name), join(uploadsDir(), name));
    await db.query("UPDATE workspace SET restore_id=? WHERE id=1").run(id);
    return names.size;
  };
}
