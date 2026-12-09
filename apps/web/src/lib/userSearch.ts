/** People whose name or email contains the search, ignoring case. A blank search keeps everyone. */
export function filterUsers<T extends { name: string; email: string }>(
  users: T[],
  search: string,
): T[] {
  const needle = search.trim().toLocaleLowerCase();
  if (!needle) return users;
  return users.filter(
    (user) =>
      user.name.toLocaleLowerCase().includes(needle) ||
      user.email.toLocaleLowerCase().includes(needle),
  );
}
