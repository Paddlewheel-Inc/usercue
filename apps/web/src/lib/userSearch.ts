/**
 * People whose name or email contains the search, ignoring case. A blank search keeps everyone.
 * Email is null for people who signed in with a provider that shares none, so they match by name only.
 */
export function filterUsers<T extends { name: string; email: string | null }>(
  users: T[],
  search: string,
): T[] {
  const needle = search.trim().toLocaleLowerCase();
  if (!needle) return users;
  return users.filter(
    (user) =>
      user.name.toLocaleLowerCase().includes(needle) ||
      (user.email ?? "").toLocaleLowerCase().includes(needle),
  );
}
