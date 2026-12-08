import { vValidator } from "@hono/valibot-validator";
import {
  EMAIL_TEMPLATE_FIELDS,
  EMAIL_TEMPLATE_INFO,
  EMAIL_TEMPLATE_KINDS,
  EMAIL_TEMPLATE_LIMITS,
  type EmailTemplate,
  unknownPlaceholders,
} from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { brandingHidden } from "../customize";
import { customTemplates, saveTemplate } from "../emailTemplates";
import { type AppEnv, requirePermission } from "../middleware";

const field = (max: number) => v.pipe(v.string(), v.trim(), v.maxLength(max));
const templateBody = v.object({
  sender: field(EMAIL_TEMPLATE_LIMITS.sender),
  subject: field(EMAIL_TEMPLATE_LIMITS.subject),
  heading: field(EMAIL_TEMPLATE_LIMITS.heading),
  message: field(EMAIL_TEMPLATE_LIMITS.message),
  button: field(EMAIL_TEMPLATE_LIMITS.button),
});

async function snapshot() {
  return {
    templates: await customTemplates(),
    watermark: !(await brandingHidden()),
  };
}

export const emailTemplates = new Hono<AppEnv>()
  .get("/email-templates", requirePermission("manage_settings"), async (c) =>
    c.json(await snapshot()),
  )

  .put(
    "/email-templates/:kind",
    requirePermission("manage_settings"),
    vValidator("param", v.object({ kind: v.picklist(EMAIL_TEMPLATE_KINDS) })),
    vValidator("json", templateBody),
    async (c) => {
      const { kind } = c.req.valid("param");
      const body = c.req.valid("json");
      const template = Object.fromEntries(
        EMAIL_TEMPLATE_FIELDS.map((name) => [name, body[name].replaceAll("\0", "")]),
      ) as EmailTemplate;
      const unknown = [
        ...new Set(
          EMAIL_TEMPLATE_FIELDS.flatMap((name) => unknownPlaceholders(kind, template[name])),
        ),
      ];
      if (unknown.length) {
        const list = unknown.map((name) => `{${name}}`).join(", ");
        return c.json(
          {
            error: `${EMAIL_TEMPLATE_INFO[kind].label} emails can't use ${list}. Use ${EMAIL_TEMPLATE_INFO[
              kind
            ].placeholders
              .map((name) => `{${name}}`)
              .join(", ")}.`,
          },
          400,
        );
      }
      await saveTemplate(kind, template);
      const reset = EMAIL_TEMPLATE_FIELDS.every((name) => template[name] === "");
      await recordAudit(
        c,
        "settings.updated",
        reset
          ? `Reset the ${EMAIL_TEMPLATE_INFO[kind].label.toLowerCase()} email`
          : `Changed the ${EMAIL_TEMPLATE_INFO[kind].label.toLowerCase()} email`,
      );
      return c.json(await snapshot());
    },
  );
