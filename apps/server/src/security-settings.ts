import { db } from "./db";
import type { SessionUser } from "./middleware";
import { hasOwnerRole } from "./roles";

export interface SecuritySettings {
  staffResetNeedsOwner: boolean;
}

interface SecurityRow {
  staff_reset_needs_owner: number;
}

const select = db.query<SecurityRow>("SELECT staff_reset_needs_owner FROM workspace WHERE id = 1");

export async function securitySettings(): Promise<SecuritySettings> {
  const row = await select.get();
  return {
    staffResetNeedsOwner: row?.staff_reset_needs_owner === 1,
  };
}

const COLUMNS: Record<keyof SecuritySettings, string> = {
  staffResetNeedsOwner: "staff_reset_needs_owner",
};

export async function saveSecuritySettings(patch: Partial<SecuritySettings>) {
  const columns: Record<string, number> = {};
  for (const [key, column] of Object.entries(COLUMNS) as [keyof SecuritySettings, string][]) {
    const value = patch[key];
    if (value !== undefined) columns[column] = value ? 1 : 0;
  }
  const names = Object.keys(columns);
  if (!names.length) return;
  const assignments = names.map((name) => `${name} = $${name}`).join(", ");
  await db.query(`UPDATE workspace SET ${assignments} WHERE id = 1`).run(columns);
}

export async function isOwnerAccount(user: SessionUser | null | undefined): Promise<boolean> {
  return Boolean(user && !user.suspended && (await hasOwnerRole(user.roles)));
}
