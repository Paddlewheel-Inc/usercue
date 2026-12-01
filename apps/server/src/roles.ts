import { PERMISSIONS, type Permission } from "@usercue/shared";
import { db } from "./db";

const OWNER_PERMS = PERMISSIONS.slice();
const STAFF_PERMS = [
  "dashboard",
  "manage_posts",
  "manage_boards",
  "manage_tasks",
] satisfies Permission[];

const insertRole = db.query<{ id: number }>(
  "INSERT INTO roles (name, key, locked, permissions) VALUES (?, ?, ?, ?) RETURNING id",
);
const findRoleByKey = db.query<{ id: number }>("SELECT id FROM roles WHERE key = ?");

export interface RoleRef {
  id: number;
  name: string;
  iconUrl: string | null;
}

export const userRolesSql = (userId: string) => `COALESCE((
  SELECT jsonb_agg(
    jsonb_build_object('id', ur_r.id, 'name', ur_r.name, 'iconUrl', NULLIF(ur_r.icon_url, ''))
    ORDER BY ur_r.position, ur_r.id
  )
  FROM user_roles ur
  JOIN roles ur_r ON ur_r.id = ur.role_id
  WHERE ur.user_id = ${userId}
), '[]'::jsonb)`;

export const userPermissionsSql = (userId: string) => `COALESCE((
  SELECT jsonb_agg(DISTINCT perm)
  FROM user_roles up
  JOIN roles up_r ON up_r.id = up.role_id
  CROSS JOIN LATERAL jsonb_array_elements_text(up_r.permissions::jsonb) AS perm
  WHERE up.user_id = ${userId}
), '[]'::jsonb)::text`;

export function readRoles(value: unknown): RoleRef[] {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const role = item as Partial<RoleRef> | null;
    if (!role || typeof role.id !== "number" || typeof role.name !== "string") return [];
    return [{ id: role.id, name: role.name, iconUrl: role.iconUrl || null }];
  });
}

const unassigned = db.query<{ id: number }>(
  "SELECT id FROM users WHERE role_id IS NULL ORDER BY id",
);
const clearUserRoles = db.query("DELETE FROM user_roles WHERE user_id = ?");
const insertUserRole = db.query(
  "INSERT INTO user_roles (user_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
);
const syncPrimary = db.query(
  `UPDATE users
   SET role_id = (
     SELECT ur.role_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = users.id ORDER BY r.position, r.id LIMIT 1
   )
   WHERE id = ?`,
);
const listUserRoleIds = db.query<{ role_id: number }>(
  "SELECT role_id FROM user_roles WHERE user_id = ? ORDER BY role_id",
);
const countWithPerm = db.query<{ n: number }>(
  `SELECT COUNT(DISTINCT ur.user_id)::int AS n
   FROM user_roles ur JOIN roles r ON r.id = ur.role_id
   WHERE r.permissions::jsonb @> ?::text::jsonb`,
);
const countRoleHolders = db.query<{ n: number }>(
  "SELECT COUNT(DISTINCT user_id)::int AS n FROM user_roles WHERE role_id = ?",
);

interface IdentityRow {
  visitor_id: string;
  provider: string;
  subject: string;
  name: string;
  email: string | null;
}

const listIdentities = db.query<IdentityRow>(
  "SELECT visitor_id, provider, subject, name, email FROM identities",
);
const findUserByEmail = db.query<{ id: number }>("SELECT id FROM users WHERE email = ?");
const findLinkedUser = db.query<{ user_id: number }>(
  "SELECT user_id FROM oauth_accounts WHERE provider = ? AND subject = ?",
);
const insertMember = db.query<{ id: number }>(
  "INSERT INTO users (email, name, password_hash, role_id) VALUES (?, ?, '', ?) RETURNING id",
);
const insertOAuthAccount = db.query(
  "INSERT INTO oauth_accounts (provider, subject, user_id) VALUES (?, ?, ?) ON CONFLICT (provider, subject) DO NOTHING",
);

export function parsePermissions(raw: string | null | undefined): Permission[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is Permission => PERMISSIONS.includes(item as Permission));
  } catch {
    return [];
  }
}

export function encodePermissions(permissions: Permission[]): string {
  return JSON.stringify(PERMISSIONS.filter((p) => permissions.includes(p)));
}

export function hasPermission(
  permissions: Permission[] | null | undefined,
  permission: Permission,
): boolean {
  return Boolean(permissions?.includes(permission));
}

async function ensureRole(
  name: string,
  key: string,
  locked: number,
  permissions: Permission[],
): Promise<number> {
  const existing = await findRoleByKey.get(key);
  if (existing) return existing.id;
  const row = await insertRole.get(name, key, locked, encodePermissions(permissions));
  if (!row) throw new Error(`Could not create the ${name} role`);
  return row.id;
}

export async function ownerRoleId(): Promise<number> {
  return ensureRole("Owner", "owner", 1, OWNER_PERMS);
}

export async function staffRoleId(): Promise<number> {
  return ensureRole("Staff", "staff", 0, STAFF_PERMS);
}

export async function memberRoleId(): Promise<number> {
  return ensureRole("Member", "member", 0, []);
}

export async function isOwnerRole(roleId: number | null | undefined): Promise<boolean> {
  return roleId === (await ownerRoleId());
}

export async function hasOwnerRole(roles: { id: number }[]): Promise<boolean> {
  const owner = await ownerRoleId();
  return roles.some((role) => role.id === owner);
}

export async function countWithPermission(permission: Permission): Promise<number> {
  return (await countWithPerm.get(JSON.stringify([permission])))?.n ?? 0;
}

export async function countOwners(): Promise<number> {
  return (await countRoleHolders.get(await ownerRoleId()))?.n ?? 0;
}

export async function countRoleUsers(roleId: number): Promise<number> {
  return (await countRoleHolders.get(roleId))?.n ?? 0;
}

export async function userRoleIds(userId: number): Promise<number[]> {
  return (await listUserRoleIds.all(userId)).map((row) => row.role_id);
}

export async function setUserRoles(userId: number, roleIds: number[]): Promise<void> {
  const ids = [...new Set(roleIds)];
  if (!ids.length) ids.push(await memberRoleId());
  await db.transaction(async () => {
    await clearUserRoles.run(userId);
    for (const id of ids) await insertUserRole.run(userId, id);
    await syncPrimary.run(userId);
  });
}

export async function addUserRole(userId: number, roleId: number): Promise<void> {
  await insertUserRole.run(userId, roleId);
  await syncPrimary.run(userId);
}

async function hasAnyOwner(): Promise<boolean> {
  return (await countOwners()) > 0;
}

async function migrateIdentities() {
  const member = await memberRoleId();
  for (const row of await listIdentities.all()) {
    const email = row.email?.trim().toLowerCase();
    if (!email) continue;
    if (await findLinkedUser.get(row.provider, row.subject)) continue;
    let user = await findUserByEmail.get(email);
    if (!user) {
      user = await insertMember.get(email, row.name || email, member);
    }
    if (user) {
      await addUserRole(user.id, member);
      await insertOAuthAccount.run(row.provider, row.subject, user.id);
    }
  }
}

export async function initRoles() {
  const owner = await ownerRoleId();
  const staff = await staffRoleId();
  await memberRoleId();

  const pending = await unassigned.all();
  if (pending.length) {
    const ownerExists = await hasAnyOwner();
    for (const [i, row] of pending.entries()) {
      await addUserRole(row.id, i === 0 && !ownerExists ? owner : staff);
    }
  }

  await migrateIdentities();
}
