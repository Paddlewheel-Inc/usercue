import { db, USER_NAME_COPIES } from "./db";

const copies = USER_NAME_COPIES.map(({ table, id, name }) =>
  db.query(`UPDATE ${table} SET ${name} = ? WHERE ${id} = ? AND ${name} <> ?`),
);

export async function copyUserName(userId: number, previous: string, name: string) {
  if (previous === name) return;
  await db.transaction(async () => {
    for (const copy of copies) await copy.run(name, userId, name);
  });
}
