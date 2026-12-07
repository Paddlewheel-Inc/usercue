import type { WorkflowStatus } from "@usercue/shared";
import { db } from "./db";

const COLUMNS = "id, name, icon, color, category, private = 1 AS private";

export const listWorkflow = db.query<WorkflowStatus>(
  `SELECT ${COLUMNS} FROM workflow_statuses ORDER BY position, id`,
);
export const listPublicWorkflow = db.query<WorkflowStatus>(
  `SELECT ${COLUMNS} FROM workflow_statuses WHERE private = 0 ORDER BY position, id`,
);
export const findWorkflowStatus = db.query<WorkflowStatus>(
  `SELECT ${COLUMNS} FROM workflow_statuses WHERE id = ?`,
);
export async function findPublicStatus(id: string) {
  const status = await findWorkflowStatus.get(id);
  return status && !status.private ? status : undefined;
}
export async function findPrivateStatus(id: string) {
  const status = await findWorkflowStatus.get(id);
  return status?.private ? status : undefined;
}
export async function workflowName(id: string) {
  return (await findWorkflowStatus.get(id))?.name ?? id;
}
export function workflowFor(staff: boolean) {
  return staff ? listWorkflow.all() : listPublicWorkflow.all();
}
