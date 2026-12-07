import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { emailPolicySnapshot, setEnabledKinds } from "../mailpolicy";
import { type AppEnv, requirePermission } from "../middleware";

const flag = v.optional(v.boolean());
const kindFlags = v.object({
  status: flag,
  shipped: flag,
  comment: flag,
  mention: flag,
  digest: flag,
  invite: flag,
});

export const emailPolicy = new Hono<AppEnv>()
  .get("/email-policy", requirePermission("manage_settings"), async (c) =>
    c.json(await emailPolicySnapshot()),
  )

  .patch(
    "/email-policy",
    requirePermission("manage_settings"),
    vValidator("json", v.object({ kinds: v.optional(kindFlags) })),
    async (c) => {
      const body = c.req.valid("json");
      if (body.kinds) await setEnabledKinds(body.kinds);
      await recordAudit(c, "settings.updated", "Changed which emails the workspace sends");
      return c.json(await emailPolicySnapshot());
    },
  );
