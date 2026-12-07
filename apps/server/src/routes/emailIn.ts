import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { IMAP_SECURITY, ImapError, isLoopbackHost } from "../imap";
import { mailboxConfig, mailboxSnapshot, saveMailbox, testMailbox } from "../imapPoll";
import {
  ALLOWED_ADDRESS_MAX,
  inboundAllowList,
  normalizeAllowEntry,
  saveInboundAllowList,
} from "../inboundfilter";
import { type AppEnv, rateLimit, requirePermission } from "../middleware";
import { hybridIntegrations } from "../transport";

async function snapshot() {
  return { allowedAddresses: await inboundAllowList(), imap: await mailboxSnapshot() };
}

const imapFields = v.object({
  enabled: v.optional(v.boolean()),
  host: v.optional(
    v.pipe(
      v.string(),
      v.trim(),
      v.maxLength(253),
      v.regex(/^[A-Za-z0-9.:[\]-]*$/, "Enter a host name like imap.example.com."),
    ),
  ),
  port: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(65535))),
  security: v.optional(v.picklist(IMAP_SECURITY)),
  user: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
  pass: v.optional(v.pipe(v.string(), v.maxLength(500))),
  folder: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
  interval: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1440))),
});

type ImapFields = v.InferOutput<typeof imapFields>;

async function checkImap(patch: ImapFields): Promise<string | null> {
  const config = await mailboxConfig(patch).catch((error: unknown) =>
    error instanceof ImapError ? error : null,
  );
  if (!config || config instanceof ImapError) {
    return config?.message ?? "Could not read the IMAP settings.";
  }
  if (config.security === "none") {
    if (hybridIntegrations) return "Hybrid-only integrations need an encrypted IMAP connection.";
    if (config.host && !isLoopbackHost(config.host)) {
      return "Use TLS or STARTTLS. Unencrypted IMAP only works for a server on this machine.";
    }
  }
  if (patch.enabled && (!config.host || !config.user || !config.pass)) {
    return "Add the IMAP server, user name, and password first.";
  }
  return null;
}

export const emailIn = new Hono<AppEnv>()
  .get("/email-in", requirePermission("manage_settings"), async (c) => c.json(await snapshot()))

  .patch(
    "/email-in",
    requirePermission("manage_settings"),
    vValidator(
      "json",
      v.object({
        imap: v.optional(imapFields),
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
      if (body.imap) {
        const problem = await checkImap(body.imap);
        if (problem) return c.json({ error: problem }, 400);
        await saveMailbox(body.imap);
      }
      await recordAudit(c, "settings.updated", "Changed the email in settings");
      return c.json(await snapshot());
    },
  )

  .post(
    "/email-in/imap/test",
    requirePermission("manage_settings"),
    rateLimit(5, 60),
    vValidator("json", imapFields),
    async (c) => {
      const patch = c.req.valid("json");
      const problem = await checkImap({ ...patch, enabled: true });
      if (problem) return c.json({ error: problem }, 400);
      try {
        const { unseen } = await testMailbox(patch);
        return c.json({
          ok: true,
          message: `Connected. ${unseen} unread ${unseen === 1 ? "message" : "messages"} waiting.`,
        });
      } catch (error) {
        const message =
          error instanceof ImapError
            ? error.message
            : `Could not reach the mail server: ${error instanceof Error ? error.message : "unknown error"}`;
        return c.json({ error: message.slice(0, 300) }, 400);
      }
    },
  );
