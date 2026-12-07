import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import {
  ALLOWED_ADDRESS_MAX,
  inboundAllowList,
  normalizeAllowEntry,
  saveInboundAllowList,
} from "../inboundfilter";
import { type AppEnv, requirePermission } from "../middleware";

async function snapshot() {
  return { allowedAddresses: await inboundAllowList() };
}

export const emailIn = new Hono<AppEnv>()
  .get("/email-in", requirePermission("manage_settings"), async (c) => c.json(await snapshot()))

  .patch(
    "/email-in",
    requirePermission("manage_settings"),
    vValidator(
      "json",
      v.object({
        allowedAddresses: v.optional(
          v.pipe(v.array(v.pipe(v.string(), v.maxLength(254))), v.maxLength(ALLOWED_ADDRESS_MAX)),
        ),
      }),
    ),
    async (c) => {
      const body = c.req.valid("json");
      if (body.allowedAddresses) {
        const entries = body.allowedAddresses.map((item) => item.trim()).filter(Boolean);
        const invalid = entries.find((item) => !normalizeAllowEntry(item));
        if (invalid) return c.json({ error: `“${invalid}” is not an email address.` }, 400);
        await saveInboundAllowList(entries);
      }
      await recordAudit(c, "settings.updated", "Changed the email in settings");
      return c.json(await snapshot());
    },
  );
