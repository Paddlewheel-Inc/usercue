import {
  EMAIL_TEMPLATE_FIELDS,
  EMAIL_TEMPLATE_INFO,
  EMAIL_TEMPLATE_KINDS,
  type EmailTemplate,
  type EmailTemplateKind,
  fillTemplate,
} from "@usercue/shared";
import { brandingHidden } from "./customize";
import { db } from "./db";
import { cleanSenderName } from "./sender";

const readOne = db.query<EmailTemplate>(
  "SELECT sender, subject, heading, message, button FROM email_templates WHERE kind = ?",
);
const readAll = db.query<EmailTemplate & { kind: string }>(
  "SELECT kind, sender, subject, heading, message, button FROM email_templates",
);
const upsert = db.query(
  `INSERT INTO email_templates (kind, sender, subject, heading, message, button)
   VALUES (?, ?, ?, ?, ?, ?)
   ON CONFLICT (kind) DO UPDATE SET sender = EXCLUDED.sender, subject = EXCLUDED.subject,
     heading = EXCLUDED.heading, message = EXCLUDED.message, button = EXCLUDED.button`,
);

const blank = (): EmailTemplate => ({
  sender: "",
  subject: "",
  heading: "",
  message: "",
  button: "",
});

export async function customTemplates(): Promise<Record<EmailTemplateKind, EmailTemplate>> {
  const rows = await readAll.all();
  return Object.fromEntries(
    EMAIL_TEMPLATE_KINDS.map((kind) => {
      const row = rows.find((item) => item.kind === kind);
      const template = blank();
      for (const field of EMAIL_TEMPLATE_FIELDS) template[field] = row?.[field] ?? "";
      return [kind, template];
    }),
  ) as Record<EmailTemplateKind, EmailTemplate>;
}

export async function saveTemplate(kind: EmailTemplateKind, template: EmailTemplate) {
  await upsert.run(
    kind,
    template.sender,
    template.subject,
    template.heading,
    template.message,
    template.button,
  );
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const oneLine = (value: string) =>
  value
    .replace(/[\r\n\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 120);

export function withWatermark(footer: string, watermark: string): string {
  if (!watermark) return footer;
  return footer ? `${footer}<br><br>${escapeHtml(watermark)}` : escapeHtml(watermark);
}

export interface RenderedEmail {
  subject: string;
  heading: string;
  message: string;
  button: string;
  senderName: string;
  customSubject: boolean;
  watermark: string;
}

const WATERMARK = "Sent with UserCue";

export async function renderEmail(
  kind: EmailTemplateKind,
  values: Record<string, string>,
): Promise<RenderedEmail> {
  const custom = (await readOne.get(kind)) ?? blank();
  const defaults = EMAIL_TEMPLATE_INFO[kind].defaults;
  const pick = (field: keyof EmailTemplate) => custom[field].trim() || defaults[field];
  const customised = EMAIL_TEMPLATE_FIELDS.some((field) => custom[field].trim() !== "");
  const plain = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, oneLine(value)]),
  );
  const strong = (value: string) => `<strong>${value}</strong>`;
  return {
    subject: oneLine(fillTemplate(pick("subject"), plain)),
    heading: fillTemplate(pick("heading"), plain, undefined, escapeHtml),
    message: fillTemplate(pick("message"), plain, strong, escapeHtml).replace(/\r?\n/g, "<br>"),
    button: oneLine(fillTemplate(pick("button"), plain)) || defaults.button,
    senderName: cleanSenderName(fillTemplate(custom.sender, plain)),
    customSubject: custom.subject.trim() !== "",
    watermark: customised && !(await brandingHidden()) ? WATERMARK : "",
  };
}
