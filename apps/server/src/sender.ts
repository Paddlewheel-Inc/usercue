export function cleanSenderName(name: string): string {
  return name
    .replace(/[\u0000-\u001f\u007f"\\<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export function withSenderName(from: string, name: string): string {
  const clean = cleanSenderName(name);
  if (!clean) return from;
  const address = (/<([^<>]+)>\s*$/.exec(from)?.[1] ?? from).trim();
  if (!address || /[\s<>"]/.test(address)) return from;
  return `"${clean}" <${address}>`;
}
