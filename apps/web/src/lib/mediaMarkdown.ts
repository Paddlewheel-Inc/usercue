export function insertMedia(text: string, at: number, fileName: string, url: string) {
  const name = fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[[\]`\s]+/g, " ")
    .trim()
    .slice(0, 80);
  const before = text.slice(0, at);
  const lead = before && !before.endsWith("\n") ? "\n" : "";
  const start = `${before}${lead}![${name}](${url})\n`;
  return { text: start + text.slice(at).replace(/^\n/, ""), caret: start.length };
}
