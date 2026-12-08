const PLACEHOLDER = /\{([a-z]+)\}/g;

export function unsupportedPlaceholders(allowed: readonly string[], text: string): string[] {
  const found = [...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? "");
  return [...new Set(found.filter((name) => !allowed.includes(name)))];
}

export function fillTemplate(
  text: string,
  values: Record<string, string>,
  wrap: (value: string) => string = (value) => value,
  escape: (value: string) => string = (value) => value,
): string {
  let out = "";
  let last = 0;
  for (const match of text.matchAll(PLACEHOLDER)) {
    const name = match[1] ?? "";
    const index = match.index ?? 0;
    if (!(name in values)) continue;
    out += escape(text.slice(last, index)) + wrap(escape(values[name] ?? ""));
    last = index + match[0].length;
  }
  return out + escape(text.slice(last));
}
