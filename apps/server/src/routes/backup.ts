import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import * as v from "valibot";
import { recordAudit } from "../audit";
import {
  BACKUP_VERSION,
  BackupError,
  contentCounts,
  exportBackup,
  parseBackup,
  restoreBackup,
  uploadStats,
} from "../backup";
import { type AppEnv, rateLimit, requirePermission } from "../middleware";
import { hasOwnerRole, hasPermission } from "../roles";
import { createZip, isZip, readZip, ZipError } from "../zip";

const MAX_RESTORE_BYTES = 512 * 1024 * 1024;

const requireOwner = createMiddleware<AppEnv>(async (c, next) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
  if (!hasPermission(user.permissions, "manage_settings") || !(await hasOwnerRole(user.roles))) {
    return c.json({ error: "Only owners can download or restore backups." }, 403);
  }
  await next();
});

const stamp = () => new Date().toISOString().slice(0, 10);

export const backup = new Hono<AppEnv>()
  .get("/status", requirePermission("manage_settings"), async (c) => {
    const user = c.get("user");
    const counts = await contentCounts(user?.id ?? null);
    return c.json({
      version: BACKUP_VERSION,
      canManage: Boolean(user && (await hasOwnerRole(user.roles))),
      empty: Object.values(counts).every((n) => n === 0),
      counts,
      uploads: uploadStats(),
    });
  })

  .get(
    "/",
    requireOwner,
    vValidator("query", v.object({ uploads: v.optional(v.picklist(["true", "false"]), "false") })),
    async (c) => {
      const withUploads = c.req.valid("query").uploads === "true";
      const { document, files } = await exportBackup(withUploads);
      await recordAudit(
        c,
        "backup.downloaded",
        withUploads ? "Downloaded a backup with uploads" : "Downloaded a backup",
      );
      c.header("Cache-Control", "no-store");
      if (!withUploads) {
        c.header("Content-Disposition", `attachment; filename="usercue-backup-${stamp()}.json"`);
        return c.json(document);
      }
      const zip = createZip([
        { name: "backup.json", data: new TextEncoder().encode(JSON.stringify(document)) },
        ...files,
      ]);
      return c.body(zip as Uint8Array<ArrayBuffer>, 200, {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="usercue-backup-${stamp()}.zip"`,
      });
    },
  )

  .post(
    "/restore",
    rateLimit(5, 60),
    requireOwner,
    vValidator("query", v.object({ replace: v.optional(v.picklist(["true", "false"]), "false") })),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (!bytes.length) return c.json({ error: "Choose a backup file to restore." }, 400);
      try {
        let raw: string;
        let files: ReturnType<typeof readZip> = [];
        if (isZip(bytes)) {
          const entries = readZip(bytes, MAX_RESTORE_BYTES);
          const manifest = entries.find((entry) => entry.name === "backup.json");
          if (!manifest) throw new BackupError("The zip archive has no backup.json.");
          raw = new TextDecoder().decode(manifest.data);
          files = entries.filter((entry) => entry !== manifest);
        } else {
          raw = new TextDecoder().decode(bytes);
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          throw new BackupError("That file is not a UserCue backup.");
        }
        const result = await restoreBackup(parseBackup(parsed), {
          userId: user.id,
          replace: c.req.valid("query").replace === "true",
          files,
        });
        return c.json({ ok: true as const, rows: result.rows, uploads: result.uploads });
      } catch (error) {
        if (error instanceof BackupError) return c.json({ error: error.message }, error.status);
        if (error instanceof ZipError) return c.json({ error: error.message }, 400);
        throw error;
      }
    },
  );
