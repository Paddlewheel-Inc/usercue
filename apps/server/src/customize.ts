import { db } from "./db";
import { planAllows } from "./entitlements";

const brandingRow = db.query<{ hide_branding: number }>(
  "SELECT hide_branding FROM workspace WHERE id = 1",
);
const setBranding = db.query("UPDATE workspace SET hide_branding = ? WHERE id = 1");

export async function brandingState() {
  const allowed = await planAllows("hideBranding");
  const requested = ((await brandingRow.get())?.hide_branding ?? 0) === 1;
  return { allowed, requested, hidden: allowed && requested };
}

export async function brandingHidden(): Promise<boolean> {
  return (await brandingState()).hidden;
}

export async function saveBrandingHidden(hidden: boolean): Promise<boolean> {
  if (hidden && !(await planAllows("hideBranding"))) return false;
  await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
  await setBranding.run(hidden ? 1 : 0);
  return true;
}
