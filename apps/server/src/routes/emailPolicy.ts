import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import {
  EMAIL_LIMIT_MAX,
  emailPolicySnapshot,
  setEmailLimits,
  setEnabledKinds,
} from "../mailpolicy";
import { type AppEnv, requirePermission } from "../middleware";

const flag = v.optional(v.boolean());
const kindFlags = v.object({
  status: flag,
  shipped: flag,
  comment: flag,
  mention: flag,
  testing: flag,
  digest: flag,
  invite: flag,
  approval: flag,
});

const limit = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(EMAIL_LIMIT_MAX));

export const emailPolicy = new Hono<AppEnv>()
  .get("/email-policy", requirePermission("manage_settings"), async (c) =>
    c.json(await emailPolicySnapshot()),
  )

  .patch(
    "/email-policy",
    requirePermission("manage_settings"),
    vValidator(
      "json",
      v.object({
        kinds: v.optional(kindFlags),
        limits: v.optional(v.object({ hourly: v.optional(limit), daily: v.optional(limit) })),
      }),
    ),
    async (c) => {
      const body = c.req.valid("json");
      if (body.kinds) await setEnabledKinds(body.kinds);
      if (body.limits) await setEmailLimits(body.limits);
      await recordAudit(c, "settings.updated", "Changed which emails the workspace sends");
      return c.json(await emailPolicySnapshot());
    },
  );
