import { ROADMAP_DEFAULTS, type WorkflowStatus } from "@usercue/shared";
import { db } from "./db";

export const WORKFLOW_COLUMNS = `id, name, icon, color, category, private = 1 AS private,
  private = 0 AND COALESCE(roadmap = 1, category IN ('planned', 'in_progress', 'complete')) AS roadmap,
  description`;

export const listWorkflow = db.query<WorkflowStatus>(
  `SELECT ${WORKFLOW_COLUMNS} FROM workflow_statuses ORDER BY position, id`,
);
export const listPublicWorkflow = db.query<WorkflowStatus>(
  `SELECT ${WORKFLOW_COLUMNS} FROM workflow_statuses WHERE private = 0 ORDER BY position, id`,
);
export const findWorkflowStatus = db.query<WorkflowStatus>(
  `SELECT ${WORKFLOW_COLUMNS} FROM workflow_statuses WHERE id = ?`,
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

const readRoadmap = db.query<{ roadmap_title: string; roadmap_intro: string }>(
  "SELECT roadmap_title, roadmap_intro FROM workspace WHERE id = 1",
);
const writeRoadmap = db.query(
  "UPDATE workspace SET roadmap_title = ?, roadmap_intro = ? WHERE id = 1",
);

export async function roadmapPage() {
  const row = await readRoadmap.get();
  return {
    title: row?.roadmap_title || ROADMAP_DEFAULTS.title,
    intro: row?.roadmap_intro || ROADMAP_DEFAULTS.intro,
    custom: Boolean(row?.roadmap_title || row?.roadmap_intro),
  };
}

export async function saveRoadmapPage(title: string, intro: string) {
  await writeRoadmap.run(title, intro);
  return roadmapPage();
}
