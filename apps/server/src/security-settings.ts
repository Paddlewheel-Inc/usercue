import { type ExtraConfirmation, readExtraConfirmations } from "@usercue/shared";
import { db } from "./db";
import type { SessionUser } from "./middleware";
import { hasOwnerRole } from "./roles";

export interface SecuritySettings {
  staffResetNeedsOwner: boolean;
  requireTwoFactorStaff: boolean;
  ownerApproval: boolean;
  extraConfirmations: ExtraConfirmation[];
}

interface SecurityRow {
  staff_reset_needs_owner: number;
  require_two_factor_staff: number;
  owner_approval: number;
  extra_confirmations: string;
}

const select = db.query<SecurityRow>(
  `SELECT staff_reset_needs_owner, require_two_factor_staff, owner_approval, extra_confirmations
   FROM workspace WHERE id = 1`,
);
const selectExtra = db.query<{ extra_confirmations: string }>(
  "SELECT extra_confirmations FROM workspace WHERE id = 1",
);

export async function securitySettings(): Promise<SecuritySettings> {
  const row = await select.get();
  return {
    staffResetNeedsOwner: row?.staff_reset_needs_owner === 1,
    requireTwoFactorStaff: row?.require_two_factor_staff === 1,
    ownerApproval: row?.owner_approval === 1,
    extraConfirmations: readExtraConfirmations(row?.extra_confirmations),
  };
}

export async function extraConfirmationOn(action: ExtraConfirmation): Promise<boolean> {
  return readExtraConfirmations((await selectExtra.get())?.extra_confirmations).includes(action);
}

const COLUMNS: Record<Exclude<keyof SecuritySettings, "extraConfirmations">, string> = {
  staffResetNeedsOwner: "staff_reset_needs_owner",
  requireTwoFactorStaff: "require_two_factor_staff",
  ownerApproval: "owner_approval",
};

export async function saveSecuritySettings(patch: Partial<SecuritySettings>) {
  const columns: Record<string, number | string> = {};
  for (const [key, column] of Object.entries(COLUMNS) as [keyof typeof COLUMNS, string][]) {
    const value = patch[key];
    if (value !== undefined) columns[column] = value ? 1 : 0;
  }
  if (patch.extraConfirmations !== undefined) {
    columns.extra_confirmations = JSON.stringify(readExtraConfirmations(patch.extraConfirmations));
  }
  const names = Object.keys(columns);
  if (!names.length) return;
  const assignments = names.map((name) => `${name} = $${name}`).join(", ");
  await db.query(`UPDATE workspace SET ${assignments} WHERE id = 1`).run(columns);
}

export async function isOwnerAccount(user: SessionUser | null | undefined): Promise<boolean> {
  return Boolean(
    user && !user.suspended && !user.twoFactorRequired && (await hasOwnerRole(user.roles)),
  );
}
