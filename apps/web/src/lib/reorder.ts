export function moveItem(
  items: { id: number }[],
  index: number,
  delta: number,
  save: (ids: number[]) => void,
) {
  const next = index + delta;
  if (next < 0 || next >= items.length) return;
  const ids = items.map((item) => item.id);
  const [id] = ids.splice(index, 1);
  if (id === undefined) return;
  ids.splice(next, 0, id);
  save(ids);
}
