import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { version } from "../../../package.json";
import { db, REMOVE_DUPLICATE_VOTES, SYNC_USER_NAMES } from "./db";
import { forgetPublishedUpdates } from "./embed";
import { env } from "./env";
import { noteRestoredAccounts } from "./restoreAccess";
import { recoverRestore, stageUploads, UPLOAD_NAME } from "./restoreFiles";
import {
  addUserRole,
  defaultRolePermissions,
  memberRoleId,
  ownerRoleId,
  staffRoleId,
} from "./roles";
import { uploadsDir } from "./uploadsDir";
import type { ZipSource } from "./zip";

export const BACKUP_FORMAT = "usercue-backup";
export const BACKUP_VERSION = 1;

export const BACKUP_TABLES = [
  "roles",
  "users",
  "user_roles",
  "discord_role_links",
  "oauth_accounts",
  "custom_icons",
  "guest_uploads",
  "site_links",
  "workflow_statuses",
  "boards",
  "board_view_roles",
  "board_fields",
  "tags",
  "tag_boards",
  "suggestion_rules",
  "automod_rules",
  "posts",
  "post_view_roles",
  "post_field_values",
  "feedback_import_rows",
  "post_followers",
  "board_followers",
  "votes",
  "comments",
  "post_revisions",
  "comment_revisions",
  "reports",
  "post_tags",
  "auto_replies",
  "auto_reply_posts",
  "status_changes",
  "post_notes",
  "post_redirects",
  "post_discord",
  "post_notices",
  "changelog_entries",
  "changelog_sections",
  "changelog_contributors",
  "changelog_posts",
  "changelog_comments",
  "changelog_reactions",
  "changelog_subscribers",
  "changelog_discord",
  "tasks",
  "task_posts",
  "task_blockers",
  "task_activity",
  "task_members",
  "task_tags",
  "staff_page_groups",
  "staff_page_entries",
  "saved_views",
  "post_github_links",
  "post_issue_links",
  "pm_links",
  "post_merge_history",
  "post_validations",
  "post_previews",
  "post_test_invites",
  "email_templates",
  "post_card_template",
  "discord_embeds",
  "messages",
  "warnings",
  "team_board",
  "audit_log",
] as const;

const SECRET_COLUMN = /cipher|hash|secret|token|password|totp/i;
const INTERNAL_SETTINGS = new Set([
  "id",
  "seen_origin",
  "restore_id",
  "assignment_cursor",
  "digest_last_sent_at",
  "maintenance_mode",
  "maintenance_reason",
  "maintenance_since",
  "maintenance_by",
]);
const INTEGRATION_SETTINGS =
  /^(smtp|postbound|inbound|ai|discord|teams|slack|captcha|recaptcha|hcaptcha|github|linear|jira)_/;
const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;
const CHUNK = 500;

export const COUNTED_TABLES = [
  "posts",
  "comments",
  "changelog_entries",
  "tasks",
  "tags",
  "board_fields",
] as const;

export interface BackupDocument {
  format: typeof BACKUP_FORMAT;
  version: number;
  appVersion: string;
  exportedAt: string;
  settings: Record<string, unknown>;
  tables: Record<string, Record<string, unknown>[]>;
  uploads: string[];
}

export class BackupError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 409 = 400,
  ) {
    super(message);
  }
}

interface ColumnInfo {
  name: string;
  identity: boolean;
}

const listColumns = db.query<{ column_name: string; is_identity: string }>(
  `SELECT column_name, is_identity FROM information_schema.columns
   WHERE table_schema = current_schema() AND table_name = ?
   ORDER BY ordinal_position`,
);

const quote = (name: string) => {
  if (!IDENTIFIER.test(name)) throw new Error(`Unexpected identifier ${name}`);
  return `"${name}"`;
};

async function columns(table: string): Promise<ColumnInfo[]> {
  const rows = await listColumns.all(table);
  return rows
    .filter((row) => IDENTIFIER.test(row.column_name))
    .map((row) => ({ name: row.column_name, identity: row.is_identity === "YES" }));
}

const exportable = (column: string) => !SECRET_COLUMN.test(column);
const safeSetting = (column: string) =>
  exportable(column) && !INTERNAL_SETTINGS.has(column) && !INTEGRATION_SETTINGS.test(column);

function uploadFiles(): string[] {
  let names: string[];
  try {
    names = readdirSync(uploadsDir());
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  return names
    .filter((name) => UPLOAD_NAME.test(name))
    .filter((name) => statSync(join(uploadsDir(), name)).isFile())
    .sort();
}

export function uploadStats() {
  const files = uploadFiles();
  let bytes = 0;
  for (const name of files) bytes += statSync(join(uploadsDir(), name)).size;
  return { files: files.length, bytes };
}

export async function contentCounts(exceptUserId: number | null) {
  return db.transaction(async () => {
    const counts: Record<string, number> = {};
    for (const table of COUNTED_TABLES) {
      const row = await db
        .query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${quote(table)}`)
        .get();
      counts[table] = row?.n ?? 0;
    }
    const users = await db
      .query<{ n: number }>("SELECT COUNT(*)::int AS n FROM users WHERE id <> COALESCE(?::int, -1)")
      .get(exceptUserId);
    counts.users = users?.n ?? 0;
    await db.exec(`
  CREATE TEMP TABLE initial_workspace (LIKE workspace INCLUDING DEFAULTS) ON COMMIT DROP;
  INSERT INTO initial_workspace(id,visitor_guide) VALUES(1,1);
  CREATE TEMP TABLE initial_board (LIKE boards INCLUDING DEFAULTS) ON COMMIT DROP;
  INSERT INTO initial_board(id,slug,name) VALUES(1,'feature-requests','Feature requests');
  CREATE TEMP TABLE initial_workflow (LIKE workflow_statuses INCLUDING DEFAULTS) ON COMMIT DROP;
  INSERT INTO initial_workflow ${defaultWorkflow};
  `);
    const initial = await db
      .query<Record<string, unknown>>("SELECT * FROM initial_workspace")
      .get();
    const current = await db
      .query<Record<string, unknown>>("SELECT * FROM workspace WHERE id=1")
      .get();
    counts.settings = Object.keys(current ?? {}).filter(
      (key) =>
        safeSetting(key) &&
        key !== "primary_owner_id" &&
        key !== "onboarding_pending" &&
        current?.[key] !== initial?.[key],
    ).length;
    const excluded = new Set<string>([
      ...COUNTED_TABLES,
      "boards",
      "users",
      "user_roles",
      "roles",
      "workflow_statuses",
    ]);
    const other = BACKUP_TABLES.filter((table) => !excluded.has(table))
      .map((table) => `EXISTS(SELECT 1 FROM ${quote(table)})`)
      .join(" OR ");
    const extra = await db
      .query<Record<string, number>>(`SELECT
   (SELECT COUNT(*)::int FROM boards b,initial_board i WHERE
     to_jsonb(b)-'id'-'created_at' <> to_jsonb(i)-'id'-'created_at') AS boards,
   (SELECT COUNT(*)::int FROM roles r WHERE NOT (
     COALESCE(?::text::jsonb ->> r.key,'')=r.permissions AND r.name=initcap(r.key) AND r.icon_url='' AND r.position=0)) AS roles,
   (EXISTS(SELECT * FROM workflow_statuses EXCEPT SELECT * FROM initial_workflow)
    OR EXISTS(SELECT * FROM initial_workflow EXCEPT SELECT * FROM workflow_statuses))::int AS workflow,
    (${other})::int AS other`)
      .get(JSON.stringify(defaultRolePermissions()));
    return { ...counts, ...extra };
  });
}

export async function exportBackup(includeUploads: boolean) {
  let folder: string | undefined;
  const release = () => {
    if (folder) rmSync(folder, { recursive: true, force: true });
  };
  try {
    return await db.transaction(async () => {
      await db.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      await db.exec(
        `LOCK TABLE workspace, ${BACKUP_TABLES.map(quote).join(", ")} IN ACCESS SHARE MODE`,
      );
      const uploads: string[] = [];
      const files: ZipSource[] = [];
      if (includeUploads) {
        mkdirSync(env.dataDir, { recursive: true });
        folder = mkdtempSync(join(env.dataDir, "export-"));
        await db.query("SELECT 1 FROM workspace").get();
        for (const name of uploadFiles()) {
          const path = join(folder, name);
          linkSync(join(uploadsDir(), name), path);
          uploads.push(name);
          files.push({ name: `uploads/${name}`, path, read: () => readFileSync(path) });
        }
      }
      const tables: Record<string, Record<string, unknown>[]> = {};
      for (const table of BACKUP_TABLES) {
        const cols = (await columns(table)).map((col) => col.name).filter(exportable);
        if (!cols.length) continue;
        const order = cols.map((_, i) => i + 1).join(", ");
        tables[table] = await db
          .query<Record<string, unknown>>(
            `SELECT ${cols.map(quote).join(", ")} FROM ${quote(table)} ORDER BY ${order}`,
          )
          .all();
      }
      const workspace =
        (await db.query<Record<string, unknown>>("SELECT * FROM workspace WHERE id = 1").get()) ??
        {};
      const settings = Object.fromEntries(
        Object.entries(workspace).filter(([column]) => safeSetting(column)),
      );

      const document: BackupDocument = {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        appVersion: version,
        exportedAt: new Date().toISOString(),
        settings,
        tables,
        uploads,
      };
      return { document, files, release };
    });
  } catch (error) {
    release();
    throw error;
  }
}

export function parseBackup(value: unknown): BackupDocument {
  const doc = value as Partial<BackupDocument> | null;
  if (!doc || typeof doc !== "object" || doc.format !== BACKUP_FORMAT) {
    throw new BackupError("That file is not a UserCue backup.");
  }
  if (typeof doc.version !== "number" || !Number.isInteger(doc.version) || doc.version < 1) {
    throw new BackupError("The backup has no valid format version.");
  }
  if (doc.version > BACKUP_VERSION) {
    throw new BackupError(
      "This file uses a newer backup format. Update UserCue before restoring it.",
    );
  }
  if (!doc.tables || typeof doc.tables !== "object" || Array.isArray(doc.tables)) {
    throw new BackupError("The backup has no tables.");
  }
  for (const [table, rows] of Object.entries(doc.tables)) {
    if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== "object")) {
      throw new BackupError(`The ${table} table in the backup is not valid.`);
    }
  }
  const settings =
    doc.settings && typeof doc.settings === "object" && !Array.isArray(doc.settings)
      ? doc.settings
      : {};
  const uploads = Array.isArray(doc.uploads)
    ? doc.uploads.filter((name): name is string => typeof name === "string")
    : [];
  return { ...(doc as BackupDocument), settings, uploads };
}

async function insertRows(table: string, rows: Record<string, unknown>[], allowed: Set<string>) {
  const present = new Set<string>();
  for (const row of rows) for (const key of Object.keys(row)) present.add(key);
  const cols = [...present].filter((name) => allowed.has(name));
  if (!cols.length || !rows.length) return;
  const list = cols.map(quote).join(", ");
  const statement = db.query(
    `INSERT INTO ${quote(table)} (${list})
     SELECT ${list} FROM jsonb_populate_recordset(NULL::${quote(table)}, ?::text::jsonb)`,
  );
  for (let i = 0; i < rows.length; i += CHUNK) {
    await statement.run(JSON.stringify(rows.slice(i, i + CHUNK)));
  }
}

const defaultWorkflow = `(id, name, icon, color, category, position) VALUES
    ('open', 'Open', 'default', '#a8a29e', 'open', 0),
    ('planned', 'Planned', 'default', '#0ea5e9', 'planned', 1),
    ('in_progress', 'In Progress', 'default', '#8b5cf6', 'in_progress', 2),
    ('complete', 'Complete', 'default', '#10b981', 'complete', 3),
    ('closed', 'Closed', 'default', '#fb7185', 'closed', 4)
   `;
const defaultStatuses = db.query(
  `INSERT INTO workflow_statuses ${defaultWorkflow} ON CONFLICT (id) DO NOTHING`,
);

interface Restorer {
  email: string;
  name: string;
  password_hash: string;
  avatar_url: string;
}

let restoring = false;
export async function restoreBackup(
  doc: BackupDocument,
  options: { userId: number; replace: boolean; files?: ZipSource[] },
) {
  if (restoring) throw new BackupError("A restore is already running.", 409);
  restoring = true;
  try {
    await recoverRestore();
    try {
      const files = options.files ?? [];
      const included = new Set(files.map((file) => file.name));
      if (doc.uploads.some((name) => !UPLOAD_NAME.test(name) || !included.has(`uploads/${name}`))) {
        throw new BackupError("The backup is missing an upload. Choose the complete zip file.");
      }
      const install = await stageUploads(files);
      return await replaceWorkspace(doc, options, install);
    } finally {
      await recoverRestore();
    }
  } finally {
    restoring = false;
  }
}

async function replaceWorkspace(
  doc: BackupDocument,
  options: { userId: number; replace: boolean },
  install: () => Promise<number>,
) {
  const restorer = await db
    .query<Restorer>("SELECT email, name, password_hash, avatar_url FROM users WHERE id = ?")
    .get(options.userId);
  if (!restorer) throw new BackupError("Your account was not found.");
  const { userId, uploads } = await db.transaction(async () => {
    await db.exec(
      `LOCK TABLE workspace, ${BACKUP_TABLES.map(quote).join(", ")} IN ACCESS EXCLUSIVE MODE`,
    );
    if (!options.replace) {
      const counts = await contentCounts(options.userId);
      const hasContent = Object.values(counts).some((n) => n > 0);
      if (hasContent) {
        throw new BackupError(
          "This workspace already has content. Confirm that the backup should replace it.",
          409,
        );
      }
    }
    const sessions = await db
      .query<{ rows: string }>(
        "SELECT COALESCE(jsonb_agg(to_jsonb(s)), '[]'::jsonb)::text AS rows FROM sessions s WHERE user_id = ?",
      )
      .get(options.userId);
    const keys = await db
      .query<{ rows: string }>(
        "SELECT COALESCE(jsonb_agg(to_jsonb(k) - 'id'), '[]'::jsonb)::text AS rows FROM api_keys k WHERE user_id = ?",
      )
      .get(options.userId);

    const known: string[] = [];
    for (const table of BACKUP_TABLES) {
      if ((await columns(table)).length) known.push(table);
    }
    const saved = await db
      .query<{ row: string }>("SELECT to_jsonb(w)::text AS row FROM workspace w WHERE id = 1")
      .get();
    await db.exec(`TRUNCATE ${known.map(quote).join(", ")} RESTART IDENTITY CASCADE`);
    if (saved) {
      await db
        .query(
          `INSERT INTO workspace
           SELECT * FROM jsonb_populate_record(NULL::workspace, ?::text::jsonb - 'primary_owner_id' - 'maintenance_by')
           ON CONFLICT (id) DO NOTHING`,
        )
        .run(saved.row);
    }

    for (const table of known) {
      const info = await columns(table);
      const allowed = new Set(info.map((col) => col.name).filter(exportable));
      await insertRows(table, doc.tables[table] ?? [], allowed);
      for (const col of info.filter((item) => item.identity)) {
        await db
          .query(
            `SELECT setval(pg_get_serial_sequence(?, ?),
               COALESCE((SELECT MAX(${quote(col.name)}) FROM ${quote(table)}), 0) + 1, false)`,
          )
          .get(quote(table), col.name);
      }
    }
    if (!doc.tables.workflow_statuses?.length) await defaultStatuses.run();
    await db.exec(REMOVE_DUPLICATE_VOTES);
    await db.exec(SYNC_USER_NAMES);

    const workspaceColumns = (await columns("workspace")).map((col) => col.name);
    const settingColumns = Object.keys(doc.settings).filter(
      (name) => safeSetting(name) && workspaceColumns.includes(name),
    );
    if (settingColumns.length) {
      const list = settingColumns.map(quote).join(", ");
      await db
        .query(
          `UPDATE workspace SET (${list}) = (
             SELECT ${list} FROM jsonb_populate_record(NULL::workspace, ?::text::jsonb)
           ) WHERE id = 1`,
        )
        .run(JSON.stringify(doc.settings));
    }
    await db
      .query(
        `UPDATE workspace SET oauth_only = 0
         WHERE id = 1 AND NOT EXISTS (SELECT 1 FROM oauth_providers WHERE enabled = 1)`,
      )
      .run();

    await ownerRoleId();
    await staffRoleId();
    await memberRoleId();
    const match = restorer.email
      ? await db
          .query<{ id: number }>(
            "SELECT id FROM users WHERE lower(email) = lower(?) ORDER BY id LIMIT 1",
          )
          .get(restorer.email)
      : undefined;
    let id: number;
    if (match) {
      id = match.id;
      await db
        .query("UPDATE users SET password_hash = ?, suspended = 0 WHERE id = ?")
        .run(restorer.password_hash, id);
    } else {
      const row = await db
        .query<{ id: number }>(
          "INSERT INTO users (email, name, password_hash, avatar_url) VALUES (?, ?, ?, ?) RETURNING id",
        )
        .get(restorer.email || null, restorer.name, restorer.password_hash, restorer.avatar_url);
      if (!row) throw new Error("Could not restore your account");
      id = row.id;
    }
    await addUserRole(id, await ownerRoleId());
    await noteRestoredAccounts(id);
    await db
      .query(
        `INSERT INTO sessions (id, user_id, expires_at)
         SELECT id, ?, expires_at FROM jsonb_populate_recordset(NULL::sessions, ?::text::jsonb)
         ON CONFLICT (id) DO NOTHING`,
      )
      .run(id, sessions?.rows ?? "[]");
    const keyColumns = (await columns("api_keys"))
      .map((col) => col.name)
      .filter((name) => name !== "id" && name !== "user_id");
    const keyList = keyColumns.map(quote).join(", ");
    await db
      .query(
        `INSERT INTO api_keys (user_id, ${keyList})
         SELECT ?, ${keyList} FROM jsonb_populate_recordset(NULL::api_keys, ?::text::jsonb)
         ON CONFLICT (key_hash) DO NOTHING`,
      )
      .run(id, keys?.rows ?? "[]");
    const uploads = await install();
    await db
      .query("INSERT INTO audit_log (actor_id, actor_name, action, summary) VALUES (?, ?, ?, ?)")
      .run(
        id,
        restorer.name,
        "backup.restored",
        `Restored a backup made ${doc.exportedAt || "at an unknown time"}`,
      );
    return { userId: id, uploads };
  });
  forgetPublishedUpdates();
  const rows = Object.fromEntries(
    Object.entries(doc.tables).map(([table, list]) => [table, list.length]),
  );
  return { userId, rows, uploads };
}
