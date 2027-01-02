import { LIMITS } from "@usercue/shared";
import { type AddressObject, type EmailAddress, type ParsedMail, simpleParser } from "mailparser";
import { clip } from "./text";

const FALLBACK_TITLE = "Email feedback";

const ADDRESS = /^[^<>\s,;@]+@[^<>\s,;@]+$/;
const SENDER_MAX_LENGTH = 1000;

// Kept free of backtracking patterns, so long values still parse quickly.
export function parseSender(raw: string): { name: string; email: string } | null {
  const value = raw.trim();
  if (value.length > SENDER_MAX_LENGTH) return null;
  const open = value.endsWith(">") ? value.lastIndexOf("<") : -1;
  const email = (open < 0 ? value : value.slice(open + 1, -1)).toLowerCase();
  const name = value.slice(0, Math.max(open, 0)).trim().replace(/^"|"$/g, "").trim();
  if (!ADDRESS.test(email) || /["<]/.test(name)) return null;
  return { name: name || email.split("@")[0] || email, email };
}

export function cleanSubject(subject: string): string {
  const stripped = subject.replace(/^\s*((re|fwd?|fw)\s*:\s*)+/i, "").trim();
  return clip(stripped || FALLBACK_TITLE, LIMITS.title);
}

export function cleanBody(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith(">"))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface ParsedMessage {
  messageId: string;
  from: string;
  to: string[];
  subject: string;
  text: string | null;
  html: string | null;
}

function formatAddresses(value: AddressObject | AddressObject[] | undefined): string[] {
  const groups = value ? (Array.isArray(value) ? value : [value]) : [];
  const flatten = (entries: EmailAddress[]): string[] =>
    entries.flatMap((entry) => {
      if (entry.group) return flatten(entry.group);
      if (!entry.address) return [];
      return [entry.name ? `${entry.name} <${entry.address}>` : entry.address];
    });
  return groups.flatMap((group) => flatten(group.value));
}

function headerAddresses(parsed: ParsedMail, name: string): string[] {
  return parsed.headerLines
    .filter((line) => line.key === name)
    .flatMap((line) => line.line.slice(line.line.indexOf(":") + 1).split(","))
    .map((value) => value.trim())
    .filter(Boolean);
}

export async function parseMessage(source: Buffer | string): Promise<ParsedMessage> {
  const parsed = await simpleParser(source, {
    skipHtmlToText: true,
    skipTextToHtml: true,
    skipTextLinks: true,
    skipImageLinks: true,
  });
  const recipients = [
    ...formatAddresses(parsed.to),
    ...formatAddresses(parsed.cc),
    ...headerAddresses(parsed, "delivered-to"),
    ...headerAddresses(parsed, "x-original-to"),
  ];
  return {
    messageId: (parsed.messageId ?? "").replace(/[<>\s]/g, ""),
    from: formatAddresses(parsed.from)[0] ?? "",
    to: [...new Set(recipients)],
    subject: parsed.subject ?? "",
    text: parsed.text ?? null,
    html: parsed.html || null,
  };
}
