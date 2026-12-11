import { db } from "./db";
import type { WorkspaceRow } from "./workspace";

const readFlags = db.query<{ onboarding_pending: number; visitor_guide: number }>(
  "SELECT onboarding_pending, visitor_guide FROM workspace WHERE id = 1",
);
const ensureRow = db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING");
const writeGuide = db.query("UPDATE workspace SET visitor_guide = ? WHERE id = 1");
const writePending = db.query("UPDATE workspace SET onboarding_pending = ? WHERE id = 1");

export async function onboardingPending(workspace?: Pick<WorkspaceRow, "onboarding_pending">) {
  return (workspace ?? (await readFlags.get()))?.onboarding_pending === 1;
}

export async function visitorGuideEnabled(workspace?: Pick<WorkspaceRow, "visitor_guide">) {
  return (workspace ?? (await readFlags.get()))?.visitor_guide === 1;
}

export async function setVisitorGuide(enabled: boolean) {
  await ensureRow.run();
  await writeGuide.run(enabled ? 1 : 0);
}

export async function startOnboarding() {
  await ensureRow.run();
  await writePending.run(1);
  await writeGuide.run(1);
}

export async function finishOnboarding() {
  await ensureRow.run();
  await writePending.run(0);
}
