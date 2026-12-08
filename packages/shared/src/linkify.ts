const URL_PATTERN = /https?:\/\/(?:(?!&(?:lt|gt|quot|#39|nbsp|#160);)[^\s<>"'])+/gi;
const TRAILING = /[.,;:!?\]}*_~]$/;
const HOST = /^https?:\/\/(?:[^/?#\s:@]+\.[^/?#\s:@]+|localhost)(?:[:/?#]|$)/i;
const SKIP_INSIDE = new Set(["a", "video", "code", "pre"]);

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function hrefValue(value: string): string {
  return value.replace(/"/g, "%22").replace(/</g, "%3C").replace(/>/g, "%3E");
}

function count(value: string, char: string): number {
  return value.split(char).length - 1;
}

function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    if (TRAILING.test(url)) {
      url = url.slice(0, -1);
      continue;
    }
    if (url.endsWith(")") && count(url, ")") > count(url, "(")) {
      url = url.slice(0, -1);
      continue;
    }
    return url;
  }
}

export function findUrls(text: string): { start: number; end: number; url: string }[] {
  const found: { start: number; end: number; url: string }[] = [];
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = trimUrl(match[0]);
    if (!HOST.test(url)) continue;
    const start = match.index ?? 0;
    found.push({ start, end: start + url.length, url });
  }
  return found;
}

function linkText(text: string): string {
  const urls = findUrls(text);
  if (!urls.length) return text;
  let out = "";
  let at = 0;
  for (const { start, end, url } of urls) {
    out += text.slice(at, start);
    out += `<a href="${hrefValue(decodeEntities(url))}">${url}</a>`;
    at = end;
  }
  return out + text.slice(at);
}

export function linkifyHtml(html: string): string {
  if (!html || !/https?:\/\//i.test(html)) return html;
  let out = "";
  let i = 0;
  const open: string[] = [];
  while (i < html.length) {
    if (html.charAt(i) === "<") {
      const close = html.indexOf(">", i + 1);
      if (close === -1) {
        out += html.slice(i);
        break;
      }
      const raw = html.slice(i + 1, close);
      const name = /^\/?\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(raw)?.[1]?.toLowerCase() ?? "";
      const tracked =
        SKIP_INSIDE.has(name) || /\bdata-mention(?:-role)?=|\bdata-section=/.test(raw);
      if (raw.startsWith("/")) {
        const idx = open.lastIndexOf(name);
        if (idx !== -1) open.splice(idx);
      } else if (tracked && !raw.endsWith("/")) {
        open.push(name);
      }
      out += html.slice(i, close + 1);
      i = close + 1;
      continue;
    }
    const next = html.indexOf("<", i);
    const text = next === -1 ? html.slice(i) : html.slice(i, next);
    out += open.length ? text : linkText(text);
    i = next === -1 ? html.length : next;
  }
  return out;
}
