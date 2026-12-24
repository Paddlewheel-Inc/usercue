import { Hono } from "hono";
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
import { BodyTooLarge } from "../bodyLimit";
import { env } from "../env";
import {
  type AppEnv,
  rateLimit,
  requireOwner as requireOwnerOf,
  requirePermission,
} from "../middleware";
import { publicOrigin } from "../oauth";
import { emailOrigin } from "../origin";
import { discard, type SavedBody, saveBody } from "../requestFile";
import {
  canEmailSetupLinks,
  emailSetupLinks,
  passwordSetupSummary,
  SETUP_LINK_TTL,
  setupLinks,
} from "../restoreAccess";
import { hasOwnerRole } from "../roles";
import { optionalStepUpError } from "../two-factor";
import { vValidator } from "../validator";
import {
  extractZipEntry,
  fileSource,
  isZip,
  listZip,
  saveZipEntry,
  ZipError,
  type ZipSource,
  zipStream,
} from "../zip";

const tooLarge = (max: number) =>
  `The backup is larger than ${Math.floor(max / 1_000_000)} MB, the most this server restores. Raise RESTORE_MAX_MB to allow more.`;

const requireOwner = requireOwnerOf("Only owners can download or restore backups.");

const stamp = () => new Date().toISOString().slice(0, 10);

export const backup = new Hono<AppEnv>()
  .get("/status", requirePermission("manage_settings"), async (c) => {
    const user = c.get("user");
    const counts = await contentCounts(user?.id ?? null);
    const canManage = Boolean(user && (await hasOwnerRole(user.roles)));
    return c.json({
      version: BACKUP_VERSION,
      canManage,
      passwords: canManage
        ? await passwordSetupSummary(emailOrigin(publicOrigin(c)))
        : { pending: 0, emailed: 0, canEmail: false },
      empty: Object.values(counts).every((n) => n === 0),
      counts,
      uploads: uploadStats(),
    });
  })

  .post("/download-check", requireOwner, async (c) => {
    const stale = await optionalStepUpError(c, "download_backup");
    return stale ?? c.json({ ok: true as const });
  })

  .get(
    "/",
    requireOwner,
    vValidator("query", v.object({ uploads: v.optional(v.picklist(["true", "false"]), "false") })),
    async (c) => {
      const stale = await optionalStepUpError(c, "download_backup");
      if (stale) return stale;
      const withUploads = c.req.valid("query").uploads === "true";
      const { document, files, release } = await exportBackup(withUploads);
      try {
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
        const zip = zipStream(
          [
            { name: "backup.json", read: () => new TextEncoder().encode(JSON.stringify(document)) },
            ...files,
          ],
          release,
        );
        return c.body(zip, 200, {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="usercue-backup-${stamp()}.zip"`,
        });
      } catch (error) {
        release();
        throw error;
      }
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
      const stale = await optionalStepUpError(c, "restore_backup");
      if (stale) return stale;
      const max = env.restoreMaxBytes;
      const declared = Number(c.req.header("content-length") ?? "0");
      if (declared > max) return c.json({ error: tooLarge(max) }, 413);
      let saved: SavedBody | null = null;
      try {
        saved = await saveBody(c.req.raw, max);
        if (!saved.size) return c.json({ error: "Choose a backup file to restore." }, 400);
        let raw: string;
        let files: ZipSource[] = [];
        const source = fileSource(saved.fd);
        if (isZip(source.read(0, 4))) {
          const entries = listZip(source, max * 2);
          const manifest = entries.find((entry) => entry.name === "backup.json");
          if (!manifest) throw new BackupError("The zip archive has no backup.json.");
          raw = new TextDecoder().decode(extractZipEntry(source, manifest));
          files = entries
            .filter((entry) => entry !== manifest)
            .map((entry) => ({
              name: entry.name,
              read: () => extractZipEntry(source, entry),
              saveTo: (path: string) => saveZipEntry(source, entry, path),
            }));
        } else {
          raw = new TextDecoder().decode(source.read(0, saved.size));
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
        if (error instanceof BodyTooLarge) return c.json({ error: tooLarge(max) }, 413);
        if (error instanceof BackupError) return c.json({ error: error.message }, error.status);
        if (error instanceof ZipError) return c.json({ error: error.message }, 400);
        throw error;
      } finally {
        if (saved) discard(saved);
      }
    },
  )

  .post("/password-setup/email", rateLimit(3, 60), requireOwner, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    const origin = emailOrigin(publicOrigin(c));
    if (!origin || !(await canEmailSetupLinks(origin))) {
      return c.json(
        { error: "These links can’t be emailed right now, so download them instead." },
        400,
      );
    }
    const result = await emailSetupLinks(origin, user.id);
    await recordAudit(
      c,
      "backup.password_links_emailed",
      `Emailed password links to ${result.sent} restored ${result.sent === 1 ? "account" : "accounts"}`,
    );
    return c.json({ ...result, ...(await passwordSetupSummary(origin)) });
  })

  .post("/password-setup/links", rateLimit(5, 60), requireOwner, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    const origin = emailOrigin(publicOrigin(c));
    if (!origin) {
      return c.json(
        {
          error:
            "Set the workspace address with PUBLIC_URL or USERCUE_DOMAIN before creating reset links.",
        },
        503,
      );
    }
    const links = await setupLinks(origin, user.id);
    await recordAudit(
      c,
      "backup.password_links_created",
      `Created password links for ${links.length} restored ${links.length === 1 ? "account" : "accounts"}`,
    );
    return c.json({ links, expiresIn: SETUP_LINK_TTL });
  });
