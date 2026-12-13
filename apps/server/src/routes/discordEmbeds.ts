import {
  DISCORD_EMBED_INFO,
  DISCORD_EMBED_KINDS,
  DISCORD_EMBED_LIMITS,
  DISCORD_EMBED_TEXT_FIELDS,
  unknownEmbedPlaceholders,
} from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { embedTemplates, resetEmbedTemplate, saveEmbedTemplate } from "../discordEmbeds";
import { type AppEnv, requirePermission } from "../middleware";
import { vValidator } from "../validator";

const text = (max: number) =>
  v.pipe(
    v.string(),
    v.transform((value) => value.replaceAll("\0", "").trim()),
    v.maxLength(max),
  );
const embedBody = v.object({
  title: v.pipe(text(DISCORD_EMBED_LIMITS.title), v.minLength(1, "Add a title.")),
  description: text(DISCORD_EMBED_LIMITS.description),
  author: text(DISCORD_EMBED_LIMITS.author),
  footer: text(DISCORD_EMBED_LIMITS.footer),
  color: v.union([v.literal(""), v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/))]),
  fields: v.boolean(),
  image: v.optional(v.boolean(), true),
});
const kindParam = v.object({ kind: v.picklist(DISCORD_EMBED_KINDS) });

export const discordEmbeds = new Hono<AppEnv>()
  .get("/discord-embeds", requirePermission("manage_settings"), async (c) =>
    c.json(await embedTemplates()),
  )

  .put(
    "/discord-embeds/:kind",
    requirePermission("manage_settings"),
    vValidator("param", kindParam),
    vValidator("json", embedBody),
    async (c) => {
      const { kind } = c.req.valid("param");
      const template = c.req.valid("json");
      const info = DISCORD_EMBED_INFO[kind];
      const unknown = [
        ...new Set(
          DISCORD_EMBED_TEXT_FIELDS.flatMap((field) =>
            unknownEmbedPlaceholders(kind, template[field]),
          ),
        ),
      ];
      if (unknown.length) {
        const list = (names: readonly string[]) => names.map((name) => `{${name}}`).join(", ");
        return c.json(
          {
            error: `This message can't use ${list(unknown)}. It can use ${list(info.placeholders)}.`,
          },
          400,
        );
      }
      await saveEmbedTemplate(kind, template);
      await recordAudit(
        c,
        "settings.updated",
        `Changed the Discord message for ${info.label.toLowerCase()}`,
      );
      return c.json(await embedTemplates());
    },
  )

  .delete(
    "/discord-embeds/:kind",
    requirePermission("manage_settings"),
    vValidator("param", kindParam),
    async (c) => {
      const { kind } = c.req.valid("param");
      await resetEmbedTemplate(kind);
      await recordAudit(
        c,
        "settings.updated",
        `Reset the Discord message for ${DISCORD_EMBED_INFO[kind].label.toLowerCase()}`,
      );
      return c.json(await embedTemplates());
    },
  );
