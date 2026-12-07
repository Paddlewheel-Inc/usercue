import type { Context } from "hono";
import { notifyOwners } from "./approval-alerts";
import { recordAudit } from "./audit";
import { db } from "./db";
import type { AppEnv, SessionUser } from "./middleware";
import { publicOrigin } from "./oauth";
import { hasOwnerRole } from "./roles";
import { securitySettings } from "./security-settings";

export interface ApprovalRow {
  id: number;
  kind: "invite" | "roles";
  email: string;
  target_id: number | null;
  role_ids: string;
  summary: string;
  requested_by: number | null;
  requested_by_name: string;
  status: string;
  created_at: number;
}

const COLUMNS =
  "id, kind, email, target_id, role_ids, summary, requested_by, requested_by_name, status, created_at";

const pendingInvite = db.query<ApprovalRow>(
  `SELECT ${COLUMNS} FROM approval_requests
   WHERE kind = 'invite' AND email = ? AND status = 'pending'`,
);
const insertRequest = db.query<ApprovalRow>(
  `INSERT INTO approval_requests (kind, email, target_id, role_ids, summary, requested_by, requested_by_name)
   VALUES (?, ?, ?, ?, ?, ?, ?)
   RETURNING ${COLUMNS}`,
);
const supersedeRoles = db.query(
  `UPDATE approval_requests SET status = 'replaced', decided_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE kind = 'roles' AND target_id = ? AND status = 'pending'`,
);
const listPendingRows = db.query<ApprovalRow>(
  `SELECT ${COLUMNS} FROM approval_requests WHERE status = 'pending' ORDER BY created_at, id`,
);
const claimRequest = db.query<ApprovalRow>(
  `UPDATE approval_requests
   SET status = ?, decided_by = ?, decided_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ? AND status = 'pending'
   RETURNING ${COLUMNS}`,
);
const reopenRequest = db.query(
  `UPDATE approval_requests SET status = 'pending', decided_by = NULL, decided_at = NULL
   WHERE id = ?`,
);

export async function needsOwnerApproval(actor: SessionUser | null | undefined) {
  if (!actor) return true;
  if (!(await securitySettings()).ownerApproval) return false;
  return !(await hasOwnerRole(actor.roles));
}

function serialize(row: ApprovalRow) {
  return {
    id: row.id,
    kind: row.kind,
    summary: row.summary,
    requestedBy: row.requested_by_name,
    createdAt: row.created_at,
  };
}

export type ApprovalRequest = ReturnType<typeof serialize>;

function queued(row: ApprovalRow) {
  return { pending: true as const, request: serialize(row) };
}

function alert(c: Context<AppEnv>, row: ApprovalRow) {
  notifyOwners(
    { summary: row.summary, requestedBy: row.requested_by, requestedByName: row.requested_by_name },
    publicOrigin(c),
  );
}

export async function queueInvite(c: Context<AppEnv>, email: string) {
  const actor = c.get("user");
  const existing = await pendingInvite.get(email);
  if (existing) return queued(existing);
  const row = await insertRequest.get(
    "invite",
    email,
    null,
    "[]",
    `Invite ${email} to staff`,
    actor?.id ?? null,
    actor?.name ?? "Someone",
  );
  if (!row) throw new Error("Could not save the approval request");
  await recordAudit(c, "staff.approval_requested", `Asked an owner to invite ${email}`);
  alert(c, row);
  return queued(row);
}

export async function queueRoleChange(
  c: Context<AppEnv>,
  person: { id: number; name: string },
  roles: { id: number; name: string }[],
) {
  const actor = c.get("user");
  const summary = `Set ${person.name}'s roles to ${roles.map((role) => role.name).join(", ")}`;
  const row = await db.transaction(async () => {
    await supersedeRoles.run(person.id);
    return insertRequest.get(
      "roles",
      "",
      person.id,
      JSON.stringify(roles.map((role) => role.id)),
      summary,
      actor?.id ?? null,
      actor?.name ?? "Someone",
    );
  });
  if (!row) throw new Error("Could not save the approval request");
  await recordAudit(c, "staff.approval_requested", `Asked an owner to approve: ${summary}`);
  alert(c, row);
  return queued(row);
}

export async function pendingApprovals() {
  return (await listPendingRows.all()).map(serialize);
}

export async function claimApproval(id: number, status: "approved" | "rejected", ownerId: number) {
  return claimRequest.get(status, ownerId, id);
}

export async function reopenApproval(id: number) {
  await reopenRequest.run(id);
}

export function approvalRoleIds(row: ApprovalRow): number[] {
  try {
    const parsed = JSON.parse(row.role_ids) as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is number => Number.isInteger(id)) : [];
  } catch {
    return [];
  }
}
