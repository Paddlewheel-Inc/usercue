import type { Context } from "hono";
import { db } from "./db";
import type { AppEnv } from "./middleware";

const RETENTION_SECONDS = 400 * 24 * 60 * 60;
const SUMMARY_LIMIT = 300;

export const AUDIT_KINDS = {
  content: ["post", "board", "import"],
  people: ["user", "staff", "role"],
  settings: ["settings", "branding", "email", "rule", "staff_page", "backup", "update"],
  developer: ["api_key", "webhook"],
} as const;
export type AuditKind = keyof typeof AUDIT_KINDS;
export const AUDIT_KIND_IDS = Object.keys(AUDIT_KINDS) as AuditKind[];

function kindOf(action: string): AuditKind | "other" {
  const area = action.split(".")[0] ?? "";
  return (
    AUDIT_KIND_IDS.find((kind) => (AUDIT_KINDS[kind] as readonly string[]).includes(area)) ??
    "other"
  );
}

interface AuditRow {
  id: number;
  actor_id: number | null;
  actor_avatar: string | null;
  actor_name: string;
  action: string;
  summary: string;
  created_at: number;
}

const insertEntry = db.query(
  "INSERT INTO audit_log (actor_id, actor_name, action, summary) VALUES (?, ?, ?, ?)",
);
const listEntries = db.query<AuditRow>(
  `SELECT a.id, a.actor_id, u.avatar_url AS actor_avatar, a.actor_name, a.action, a.summary, a.created_at
   FROM audit_log a
   LEFT JOIN users u ON u.id = a.actor_id
   WHERE ($before::int IS NULL OR a.id < $before::int)
     AND ($areas::text IS NULL OR split_part(a.action, '.', 1) = ANY(string_to_array($areas::text, ',')))
   ORDER BY a.id DESC
   LIMIT $limit::int`,
);
const pruneEntries = db.query("DELETE FROM audit_log WHERE created_at < ?");

export async function recordAudit(c: Context<AppEnv>, action: string, summary: string) {
  await recordAuditAs(c.get("user"), action, summary);
}

export async function recordAuditAs(
  actor: { id: number | null; name: string } | null | undefined,
  action: string,
  summary: string,
) {
  try {
    await insertEntry.run(
      actor?.id ?? null,
      actor?.name ?? "System",
      action,
      summary.slice(0, SUMMARY_LIMIT),
    );
  } catch (error) {
    console.error("Could not write the audit log:", error);
  }
}

export async function listAudit(before: number | null, limit: number, kind: AuditKind | null) {
  const rows = await listEntries.all({
    before,
    limit: limit + 1,
    areas: kind ? AUDIT_KINDS[kind].join(",") : null,
  });
  const page = rows.slice(0, limit);
  return {
    entries: page.map((row) => ({
      id: row.id,
      action: row.action,
      kind: kindOf(row.action),
      summary: row.summary,
      actorId: row.actor_id,
      actorName: row.actor_name,
      actorAvatar: row.actor_avatar || null,
      createdAt: row.created_at,
    })),
    nextBefore: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
  };
}

export async function pruneAudit() {
  await pruneEntries.run(Math.floor(Date.now() / 1000) - RETENTION_SECONDS);
}
