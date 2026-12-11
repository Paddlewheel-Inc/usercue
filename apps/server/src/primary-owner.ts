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
const listOwnerRows = db.query<{
  id: number;
  name: string;
  email: string | null;
  co_owner: number;
  suspended: number;
}>(
  `SELECT u.id, u.name, u.email, u.co_owner, u.suspended FROM users u
   JOIN user_roles ur ON ur.user_id = u.id
   JOIN roles r ON r.id = ur.role_id
   WHERE r.key = 'owner'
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

const markCoOwner = db.query("UPDATE users SET co_owner = 1 WHERE id = ?");
const unmarkCoOwner = db.query("UPDATE users SET co_owner = 0 WHERE id = ? AND co_owner = 1");

export async function isActiveOwner(userId: number): Promise<boolean> {
  return Boolean(await ownerCandidate.get(userId));
}

export async function setCoOwner(userId: number, coOwner: boolean): Promise<boolean> {
  return (await (coOwner ? markCoOwner : unmarkCoOwner).run(userId)).changes > 0;
}

export async function listOwners({ includeSuspended = false } = {}) {
  return (await listOwnerRows.all())
    .filter((row) => includeSuspended || row.suspended === 0)
    .map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email ?? "",
      coOwner: row.co_owner === 1,
      suspended: row.suspended === 1,
    }));
}
