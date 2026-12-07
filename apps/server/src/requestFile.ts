import { closeSync, mkdirSync, openSync, readdirSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { BodyTooLarge } from "./bodyLimit";
import { env } from "./env";

export interface SavedBody {
  path: string;
  fd: number;
  size: number;
}

export function tempDir(): string {
  const dir = join(env.dataDir, "tmp");
  mkdirSync(dir, { recursive: true });
  return dir;
}

const STALE_MS = 24 * 60 * 60 * 1000;

function pruneStale(dir: string) {
  for (const name of readdirSync(dir)) {
    if (!name.startsWith("restore-")) continue;
    const path = join(dir, name);
    try {
      if (Date.now() - statSync(path).mtimeMs > STALE_MS) rmSync(path, { force: true });
    } catch {}
  }
}

export async function saveBody(request: Request, max: number): Promise<SavedBody> {
  const dir = tempDir();
  pruneStale(dir);
  const path = join(dir, `restore-${crypto.randomUUID()}`);
  const fd = openSync(path, "w+", 0o600);
  const saved: SavedBody = { path, fd, size: 0 };
  try {
    if (request.body) {
      for await (const chunk of request.body) {
        saved.size += chunk.byteLength;
        if (saved.size > max) throw new BodyTooLarge();
        let done = 0;
        while (done < chunk.byteLength) done += writeSync(fd, chunk, done);
      }
    }
    return saved;
  } catch (error) {
    discard(saved);
    throw error;
  }
}

export function discard(saved: SavedBody) {
  try {
    closeSync(saved.fd);
  } catch {}
  rmSync(saved.path, { force: true });
}
