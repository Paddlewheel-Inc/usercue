import { stripHtml } from "./html";
import { markdownToHtml } from "./markdown";

export const FIELD_KINDS = [
  "short_text",
  "long_text",
  "number",
  "select",
  "checkbox",
  "url",
] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

export const FIELD_KIND_LABELS: Record<FieldKind, string> = {
  short_text: "Short text",
  long_text: "Long text",
  number: "Number",
  select: "Single select",
  checkbox: "Checkbox",
  url: "Link",
};

export const FIELD_LIMITS = {
  count: 20,
  label: 80,
  help: 200,
  options: 20,
  option: 60,
  shortText: 200,
  longText: 2000,
  url: 500,
  template: 4000,
  titlePattern: 200,
} as const;

export interface BoardField {
  id: number;
  kind: FieldKind;
  label: string;
  help: string;
  required: boolean;
  staffOnly: boolean;
  options: string[];
}

export type FieldValue = string | number | boolean;

export interface PostFieldValue {
  id: number;
  label: string;
  kind: FieldKind;
  value: FieldValue;
  staffOnly?: boolean;
  shownInPost?: boolean;
}

export interface PostRequirements {
  titleMin: number;
  titleMax: number;
  bodyMin: number;
  bodyMax: number;
  bodyRequired: boolean;
}

export type FieldCheck = { ok: true; value: string | null } | { ok: false; error: string };

export function isFieldKind(value: string): value is FieldKind {
  return (FIELD_KINDS as readonly string[]).includes(value);
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function checkFieldValue(field: BoardField, raw: unknown): FieldCheck {
  const missing = (): FieldCheck =>
    field.required
      ? { ok: false, error: `${field.label} is required.` }
      : { ok: true, value: null };
  if (raw === undefined || raw === null) return missing();
  if (field.kind === "checkbox") {
    const on = raw === true || raw === "true" || raw === "yes" || raw === 1;
    return on ? { ok: true, value: "yes" } : missing();
  }
  if (field.kind === "number") {
    const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
    if (!text) return missing();
    const value = Number(text);
    if (!Number.isFinite(value) || Math.abs(value) > 1e15) {
      return { ok: false, error: `${field.label} must be a number.` };
    }
    return { ok: true, value: String(value) };
  }
  if (typeof raw !== "string") return { ok: false, error: `${field.label} must be text.` };
  const value = raw.trim();
  if (!value) return missing();
  if (field.kind === "select") {
    return field.options.includes(value)
      ? { ok: true, value }
      : { ok: false, error: `Choose an option for ${field.label}.` };
  }
  if (field.kind === "url") {
    if (value.length > FIELD_LIMITS.url || !isHttpUrl(value)) {
      return {
        ok: false,
        error: `${field.label} must be a web address starting with http:// or https://.`,
      };
    }
    return { ok: true, value };
  }
  const max = field.kind === "long_text" ? FIELD_LIMITS.longText : FIELD_LIMITS.shortText;
  if (value.length > max) {
    return { ok: false, error: `${field.label} can be up to ${max} characters.` };
  }
  return { ok: true, value };
}

export function readFieldValue(kind: FieldKind, stored: string): FieldValue {
  if (kind === "checkbox") return stored === "yes";
  if (kind === "number") {
    const value = Number(stored);
    return Number.isFinite(value) ? value : stored;
  }
  return stored;
}

export function fieldValueText(kind: FieldKind, value: FieldValue | undefined | null): string {
  if (value === undefined || value === null || value === "") return "";
  if (kind === "checkbox") return value === true || value === "yes" ? "Yes" : "";
  return String(value);
}

export function fillPattern(
  pattern: string,
  fields: BoardField[],
  values: Record<string, FieldValue | undefined>,
): string {
  const byLabel = new Map(fields.map((field) => [field.label.trim().toLowerCase(), field]));
  return pattern.replace(/\{([^{}\n]{1,80})\}/g, (token, name: string) => {
    const field = byLabel.get(name.trim().toLowerCase());
    if (!field) return token;
    if (field.staffOnly) return "";
    return fieldValueText(field.kind, values[String(field.id)]);
  });
}

export function patternTokens(pattern: string, fields: BoardField[]): BoardField[] {
  const labels = new Set(
    [...pattern.matchAll(/\{([^{}\n]{1,80})\}/g)].map((match) =>
      (match[1] ?? "").trim().toLowerCase(),
    ),
  );
  return fields.filter((field) => labels.has(field.label.trim().toLowerCase()));
}

function tokenNames(pattern: string): Set<string> {
  return new Set(
    [...pattern.matchAll(/\{([^{}\n]{1,80})\}/g)].map((match) =>
      (match[1] ?? "").trim().toLowerCase(),
    ),
  );
}

const flatText = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();

export function markShownAnswers(
  answers: PostFieldValue[],
  form: { form: boolean; template: string; titlePattern: string },
  post: { title: string; body: string },
): PostFieldValue[] {
  if (!form.form) return answers;
  const names = tokenNames(`${form.titlePattern}\n${form.template}`);
  if (!names.size) return answers;
  const text = flatText(`${post.title} ${stripHtml(post.body)}`);
  return answers.map((answer) => {
    if (answer.staffOnly || !names.has(answer.label.trim().toLowerCase())) return answer;
    const value = flatText(
      stripHtml(markdownToHtml(fieldValueText(answer.kind, answer.value), { headings: true })),
    );
    return value && text.includes(value) ? { ...answer, shownInPost: true } : answer;
  });
}

export function templateHtml(template: string): string {
  return template.trim() ? markdownToHtml(template, { headings: true }) : "";
}

export function buildFormTitle(
  pattern: string,
  fields: BoardField[],
  values: Record<string, FieldValue | undefined>,
  max: number,
): string {
  return fillPattern(pattern, fields, values).replace(/\s+/g, " ").trim().slice(0, max).trim();
}

export function buildFormBody(
  template: string,
  fields: BoardField[],
  values: Record<string, FieldValue | undefined>,
): string {
  return templateHtml(fillPattern(template, fields, values));
}

export function bodyLength(html: string, template = ""): number {
  let text = stripHtml(html).replace(/\s+/g, " ").trim();
  for (const line of template.split("\n")) {
    const part = stripHtml(markdownToHtml(line, { headings: true }));
    if (!part) continue;
    const index = text.indexOf(part);
    if (index >= 0) text = `${text.slice(0, index)} ${text.slice(index + part.length)}`;
  }
  return text.replace(/\s+/g, " ").trim().length;
}

export function hasDescription(html: string, template = ""): boolean {
  return bodyLength(html, template) > 0 || /<(?:img|video)\b/i.test(html);
}

export function titleLength(title: string): number {
  return title.trim().length;
}

export function requirementProblem(
  requirements: PostRequirements,
  title: string,
  body: string | null,
  template = "",
): string | null {
  const t = titleLength(title);
  if (requirements.titleMin && t < requirements.titleMin) {
    return `The title needs at least ${requirements.titleMin} characters.`;
  }
  if (requirements.titleMax && t > requirements.titleMax) {
    return `The title can be up to ${requirements.titleMax} characters.`;
  }
  if (body === null) return null;
  if (requirements.bodyRequired && !hasDescription(body, template)) {
    return "The description needs some text or an image.";
  }
  const b = bodyLength(body, template);
  if (requirements.bodyMin && b < requirements.bodyMin) {
    return `The description needs at least ${requirements.bodyMin} characters.`;
  }
  if (requirements.bodyMax && b > requirements.bodyMax) {
    return `The description can be up to ${requirements.bodyMax} characters.`;
  }
  return null;
}
