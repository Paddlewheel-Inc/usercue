import { db, USER_NAME_COPIES } from "./db";

export interface SignInProfile {
  name: string;
  avatarUrl: string | null;
  source: "provider" | "app";
}

const copies = USER_NAME_COPIES.map(({ table, id, name }) =>
  db.query(`UPDATE ${table} SET ${name} = ? WHERE ${id} = ? AND ${name} <> ?`),
);
const findPerson = db.query<{ name: string; name_chosen: number; avatar_url: string }>(
  "SELECT name, name_chosen, avatar_url FROM users WHERE id = ?",
);
const setProfile = db.query("UPDATE users SET name = ?, avatar_url = ? WHERE id = ?");

export async function copyUserName(userId: number, previous: string, name: string) {
  if (previous === name) return;
  await db.transaction(async () => {
    for (const copy of copies) await copy.run(name, userId, name);
  });
}

export async function applySignInProfile(userId: number, profile: SignInProfile) {
  await db.transaction(async () => {
    const person = await findPerson.get(userId);
    if (!person) return;
    const name =
      profile.source === "provider" && person.name_chosen === 1 ? person.name : profile.name;
    const avatar =
      profile.source === "app"
        ? (profile.avatarUrl ?? person.avatar_url)
        : person.avatar_url || (profile.avatarUrl ?? "");
    await setProfile.run(name, avatar, userId);
    await copyUserName(userId, person.name, name);
  });
}
