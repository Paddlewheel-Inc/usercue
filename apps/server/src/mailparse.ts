import { LIMITS } from "@usercue/shared";
import { type AddressObject, type EmailAddress, type ParsedMail, simpleParser } from "mailparser";
import { clip } from "./text";

const FALLBACK_TITLE = "Email feedback";

const NAMED_ADDRESS = /^\s*"?([^"<]*?)"?\s*<([^<>\s,;]+@[^<>\s,;]+)>\s*$/;
const BARE_ADDRESS = /^\s*([^<>\s,;]+@[^<>\s,;]+)\s*$/;

export function parseSender(raw: string): { name: string; email: string } | null {
  const named = NAMED_ADDRESS.exec(raw);
  const email = (named?.[2] ?? BARE_ADDRESS.exec(raw)?.[1])?.toLowerCase();
  if (!email) return null;
  return { name: named?.[1]?.trim() || email.split("@")[0] || email, email };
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
