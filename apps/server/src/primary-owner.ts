import { db } from "./db";

const storedOwner = db.query<{ id: number }>(
  `SELECT w.primary_owner_id AS id
   FROM workspace w
   WHERE w.id = 1 AND w.primary_owner_id IS NOT NULL AND EXISTS (
     SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
     WHERE r.key = 'owner' AND ur.user_id = w.primary_owner_id
   )`,
);
const earliestOwner = db.query<{ id: number }>(
  `SELECT u.id
   FROM users u
   JOIN user_roles ur ON ur.user_id = u.id
   JOIN roles r ON r.id = ur.role_id
   WHERE r.key = 'owner'
   ORDER BY u.created_at, u.id
   LIMIT 1`,
);
const savePrimary = db.query("UPDATE workspace SET primary_owner_id = ? WHERE id = 1");
const ownerCandidate = db.query<{ id: number }>(
  `SELECT u.id FROM users u
   JOIN user_roles ur ON ur.user_id = u.id
   JOIN roles r ON r.id = ur.role_id
   WHERE r.key = 'owner' AND u.id = ? AND u.suspended = 0`,
);
const listOwnerRows = db.query<{ id: number; name: string; email: string | null }>(
  `SELECT u.id, u.name, u.email FROM users u
   JOIN user_roles ur ON ur.user_id = u.id
   JOIN roles r ON r.id = ur.role_id
   WHERE r.key = 'owner' AND u.suspended = 0
   ORDER BY u.created_at, u.id`,
);

export async function primaryOwnerId(): Promise<number | null> {
  const stored = await storedOwner.get();
  if (stored) return stored.id;
  const earliest = await earliestOwner.get();
  if (!earliest) return null;
  await savePrimary.run(earliest.id);
  return earliest.id;
}

export async function isPrimaryOwner(userId: number | null | undefined): Promise<boolean> {
  if (!userId) return false;
  return (await primaryOwnerId()) === userId;
}

export async function setPrimaryOwner(userId: number) {
  await savePrimary.run(userId);
}

export async function isActiveOwner(userId: number): Promise<boolean> {
  return Boolean(await ownerCandidate.get(userId));
}

export async function listOwners() {
  return (await listOwnerRows.all()).map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email ?? "",
  }));
}
