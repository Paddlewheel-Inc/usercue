export interface ParsedMessage {
  messageId: string;
  from: string;
  to: string[];
  subject: string;
  text: string | null;
  html: string | null;
}

type Headers = Map<string, string[]>;

const MAX_DEPTH = 8;

function decodeCharset(bytes: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset.trim().toLowerCase() || "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function latin1Bytes(value: string): Uint8Array {
  return Uint8Array.from(value, (char) => char.charCodeAt(0) & 0xff);
}

function decodeQuotedPrintable(value: string, header = false): Uint8Array {
  const source = header ? value.replace(/_/g, " ") : value.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    const hex = source.slice(i + 1, i + 3);
    if (char === "=" && /^[0-9a-f]{2}$/i.test(hex)) {
      bytes.push(Number.parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(char.charCodeAt(0) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

export function decodeWords(value: string): string {
  return value
    .replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, "$1")
    .replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_, charset, encoding, text) => {
      const bytes =
        encoding.toLowerCase() === "b"
          ? Uint8Array.from(Buffer.from(text, "base64"))
          : decodeQuotedPrintable(text, true);
      return decodeCharset(bytes, charset);
    });
}

function parseHeaders(block: string): Headers {
  const headers: Headers = new Map();
  const unfolded = block.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    const rawValue = line.slice(colon + 1).trim();
    const value = /[\x80-\xff]/.test(rawValue)
      ? decodeCharset(latin1Bytes(rawValue), "utf-8")
      : rawValue;
    headers.set(name, [...(headers.get(name) ?? []), value]);
  }
  return headers;
}

function header(headers: Headers, name: string): string {
  return headers.get(name)?.[0] ?? "";
}

function parameter(value: string, name: string): string {
  const match = new RegExp(`;\\s*${name}\\*?=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]+))`, "i").exec(
    value,
  );
  const raw = match?.[1] ?? match?.[2] ?? "";
  const extended = /^([^']*)'[^']*'(.*)$/.exec(raw);
  if (extended) {
    try {
      return decodeCharset(
        Uint8Array.from(Buffer.from(decodeURIComponent(extended[2]!), "latin1")),
        extended[1]!,
      );
    } catch {
      return extended[2]!;
    }
  }
  return raw.replace(/\\(.)/g, "$1");
}

function splitMessage(raw: string): { headers: Headers; body: string } {
  const match = /\r?\n\r?\n/.exec(raw);
  if (!match) return { headers: parseHeaders(raw), body: "" };
  return {
    headers: parseHeaders(raw.slice(0, match.index)),
    body: raw.slice(match.index + match[0].length),
  };
}

function decodeBody(body: string, headers: Headers): string {
  const encoding = header(headers, "content-transfer-encoding").toLowerCase();
  const charset = parameter(header(headers, "content-type"), "charset") || "utf-8";
  if (encoding === "base64") {
    return decodeCharset(Uint8Array.from(Buffer.from(body.replace(/\s+/g, ""), "base64")), charset);
  }
  if (encoding === "quoted-printable") return decodeCharset(decodeQuotedPrintable(body), charset);
  return decodeCharset(latin1Bytes(body), charset);
}

function findParts(
  raw: string,
  depth: number,
  found: { text: string | null; html: string | null },
) {
  if (depth > MAX_DEPTH || (found.text !== null && found.html !== null)) return;
  const { headers, body } = splitMessage(raw);
  const type = header(headers, "content-type") || "text/plain";
  const mime = type.split(";")[0]!.trim().toLowerCase();
  const disposition = header(headers, "content-disposition").toLowerCase();
  if (disposition.startsWith("attachment")) return;
  if (mime.startsWith("multipart/")) {
    const boundary = parameter(type, "boundary");
    if (!boundary) return;
    const marker = `--${boundary}`;
    const sections = body.split(marker).slice(1);
    for (const section of sections) {
      if (section.startsWith("--")) break;
      findParts(section.replace(/^\r?\n/, "").replace(/\r?\n$/, ""), depth + 1, found);
    }
    return;
  }
  if (mime === "message/rfc822") return;
  if (mime === "text/plain" && found.text === null) found.text = decodeBody(body, headers);
  if (mime === "text/html" && found.html === null) found.html = decodeBody(body, headers);
}

function addressList(value: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  let angle = 0;
  for (const char of value) {
    if (char === '"') quoted = !quoted;
    if (!quoted && char === "<") angle++;
    if (!quoted && char === ">") angle = Math.max(0, angle - 1);
    if (!quoted && angle === 0 && char === ",") {
      if (current.trim()) out.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

export function parseMessage(source: Buffer | string): ParsedMessage {
  const raw = typeof source === "string" ? source : source.toString("latin1");
  const { headers } = splitMessage(raw);
  const found = { text: null as string | null, html: null as string | null };
  findParts(raw, 0, found);
  const recipients = ["to", "cc", "delivered-to", "x-original-to"].flatMap((name) =>
    (headers.get(name) ?? []).flatMap((value) => addressList(decodeWords(value))),
  );
  return {
    messageId: header(headers, "message-id").replace(/[<>\s]/g, ""),
    from: decodeWords(header(headers, "from")),
    to: [...new Set(recipients)],
    subject: decodeWords(header(headers, "subject")),
    text: found.text,
    html: found.html,
  };
}
