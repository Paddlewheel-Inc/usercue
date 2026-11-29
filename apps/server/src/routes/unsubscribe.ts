import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { db } from "../db";
import { type AppEnv, rateLimit } from "../middleware";
import { EMAIL_KIND_LABELS, type EmailKind, parseUnsubscribeToken } from "../unsubscribe";

interface PrefRow {
  email: string | null;
  email_updates: number;
  email_digest: number;
}

const findPrefs = db.query<PrefRow>(
  "SELECT email, email_updates, email_digest FROM users WHERE id = ?",
);
const setUpdates = db.query("UPDATE users SET email_updates = ? WHERE id = ?");
const setDigest = db.query("UPDATE users SET email_digest = ? WHERE id = ?");

function maskEmail(email: string | null): string {
  if (!email) return "your account";
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}${"•".repeat(Math.max(local.length - 1, 2))}@${domain}`;
}

function describe(row: PrefRow, kind: EmailKind) {
  return {
    email: maskEmail(row.email),
    kind,
    label: EMAIL_KIND_LABELS[kind],
    subscribed: (kind === "updates" ? row.email_updates : row.email_digest) === 1,
  };
}

export const unsubscribe = new Hono<AppEnv>()
  .get("/:token", rateLimit(30, 60), async (c) => {
    const parsed = parseUnsubscribeToken(c.req.param("token"));
    if (!parsed) return c.json({ error: "This unsubscribe link is not valid." }, 404);
    const row = await findPrefs.get(parsed.userId);
    if (!row) return c.json({ error: "This unsubscribe link is not valid." }, 404);
    return c.json(describe(row, parsed.kind));
  })

  .post(
    "/:token",
    rateLimit(30, 60),
    vValidator("query", v.object({ subscribe: v.optional(v.picklist(["1"])) })),
    async (c) => {
      const parsed = parseUnsubscribeToken(c.req.param("token"));
      if (!parsed) return c.json({ error: "This unsubscribe link is not valid." }, 404);
      const row = await findPrefs.get(parsed.userId);
      if (!row) return c.json({ error: "This unsubscribe link is not valid." }, 404);

      const value = c.req.valid("query").subscribe === "1" ? 1 : 0;
      if (parsed.kind === "updates") await setUpdates.run(value, parsed.userId);
      else await setDigest.run(value, parsed.userId);

      const fresh = (await findPrefs.get(parsed.userId)) ?? row;
      return c.json(describe(fresh, parsed.kind));
    },
  );
