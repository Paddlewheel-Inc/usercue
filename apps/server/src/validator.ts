import { vValidator as valibotValidator } from "@hono/valibot-validator";
import type { Context, Env, ValidationTargets } from "hono";
import type { BaseIssue, GenericSchema, GenericSchemaAsync } from "valibot";

type Issue = BaseIssue<unknown>;

// Valibot's built-in message, used when a schema gives none of its own.
const DEFAULT_MESSAGE = /^Invalid [^:]+: (?:Expected [\s\S]* but r|R)eceived [\s\S]*$/;

const ACRONYMS: Record<string, string> = {
  id: "ID",
  ids: "IDs",
  url: "URL",
  urls: "URLs",
  api: "API",
  smtp: "SMTP",
  imap: "IMAP",
  ip: "IP",
  html: "HTML",
  rss: "RSS",
};
const LABELS: Record<string, string> = { q: "Search" };

function fieldName(issue: Issue): string {
  const key = issue.path
    ?.map((item) => item.key)
    .filter((item): item is string => typeof item === "string" && !/^\d+$/.test(item))
    .at(-1);
  if (!key) return "The request";
  if (LABELS[key]) return LABELS[key];
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((word) => ACRONYMS[word] ?? word);
  const label = words.join(" ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function ownMessage(issue: Issue): string | undefined {
  if (!DEFAULT_MESSAGE.test(issue.message)) return issue.message;
  for (const nested of issue.issues ?? []) {
    const message = ownMessage(nested);
    if (message) return message;
  }
  return undefined;
}

function describe(issue: Issue): string {
  const field = fieldName(issue);
  const { requirement } = issue as { requirement?: unknown };
  const isText = typeof issue.input === "string";
  switch (issue.type) {
    case "max_length":
      return isText
        ? `${field} is too long. Use at most ${requirement} characters.`
        : `${field} has too many items. Use at most ${requirement}.`;
    case "min_length":
      if (isText) {
        return requirement === 1
          ? `${field} can't be empty.`
          : `${field} is too short. Use at least ${requirement} characters.`;
      }
      return `${field} needs at least ${requirement} ${requirement === 1 ? "item" : "items"}.`;
    case "max_value":
      return `${field} is too high. Use at most ${requirement}.`;
    case "min_value":
      return `${field} is too low. Use at least ${requirement}.`;
    case "email":
      return field === "Email"
        ? "Enter a valid email address."
        : `${field} must be a valid email address.`;
    case "url":
      return `${field} must be a valid web address.`;
    case "integer":
      return `${field} must be a whole number.`;
  }
  return issue.kind === "schema" ? `${field} is missing or not valid.` : `${field} is not valid.`;
}

/** Turns valibot issues into one sentence a person can act on. */
export function validationMessage(issues: readonly Issue[]): string {
  const issue = issues[0];
  if (!issue) return "The request is not valid.";
  return ownMessage(issue) ?? describe(issue);
}

/**
 * `vValidator` from `@hono/valibot-validator`, but a failure returns `{ error }` with status 400,
 * which the web client shows as is, instead of the raw parse result with the input echoed back.
 */
export const vValidator = <
  T extends GenericSchema | GenericSchemaAsync,
  Target extends keyof ValidationTargets,
  E extends Env,
  P extends string,
>(
  target: Target,
  schema: T,
) =>
  valibotValidator(target, schema, (result, c: Context<E, P>) => {
    if (!result.success) return c.json({ error: validationMessage(result.issues) }, 400);
  });
