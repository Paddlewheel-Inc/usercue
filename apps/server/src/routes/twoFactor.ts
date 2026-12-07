import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { type AppEnv, rateLimit, requireUser } from "../middleware";
import { hasPermission } from "../roles";
import { securitySettings } from "../security-settings";
import {
  confirmIdentity,
  finishChallenge,
  finishSetup,
  markConfirmed,
  newRecoveryCodes,
  startSetup,
  stepUpError,
  turnOffTwoFactor,
  twoFactorState,
  verifySecondFactor,
} from "../two-factor";
import { workspaceBranding } from "../workspace";

const codeBody = v.object({ code: v.pipe(v.string(), v.trim(), v.minLength(6), v.maxLength(20)) });

export const twoFactor = new Hono<AppEnv>()
  .post("/login/two-factor", rateLimit(10, 60), vValidator("json", codeBody), async (c) => {
    const outcome = await finishChallenge(c, c.req.valid("json").code);
    if (outcome === "expired") {
      return c.json({ error: "Your sign-in expired. Enter your password again." }, 410);
    }
    if (outcome === "invalid") return c.json({ error: "That code didn't work." }, 401);
    return c.json({ ok: true as const });
  })

  .get("/two-factor", requireUser, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    return c.json(await twoFactorState(user.id));
  })

  .post("/two-factor/setup", requireUser, rateLimit(5, 60), async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    const state = await twoFactorState(user.id);
    if (!state.available) {
      return c.json({ error: "Set a password before you turn on two-factor." }, 400);
    }
    if (state.enabled) return c.json({ error: "Two-factor is already on." }, 400);
    const stale = await stepUpError(c);
    if (stale) return stale;
    const issuer = (await workspaceBranding()).name || "UserCue";
    return c.json(await startSetup(user.id, issuer, user.email || user.name));
  })

  .post(
    "/two-factor/enable",
    requireUser,
    rateLimit(10, 60),
    vValidator("json", codeBody),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const codes = await finishSetup(user.id, c.req.valid("json").code);
      if (!codes) return c.json({ error: "That code didn't work. Try the newest one." }, 400);
      await markConfirmed(c);
      await recordAudit(c, "user.two_factor", `${user.name} turned on two-factor`);
      return c.json({ recoveryCodes: codes });
    },
  )

  .post(
    "/two-factor/disable",
    requireUser,
    rateLimit(10, 60),
    vValidator("json", codeBody),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (hasPermission(user.permissions, "dashboard")) {
        if ((await securitySettings()).requireTwoFactorStaff) {
          return c.json({ error: "This workspace requires two-factor for staff." }, 400);
        }
      }
      if (!(await verifySecondFactor(user.id, c.req.valid("json").code))) {
        return c.json({ error: "That code didn't work." }, 400);
      }
      await turnOffTwoFactor(user.id);
      await recordAudit(c, "user.two_factor", `${user.name} turned off two-factor`);
      return c.json(await twoFactorState(user.id));
    },
  )

  .post(
    "/two-factor/recovery-codes",
    requireUser,
    rateLimit(10, 60),
    vValidator("json", codeBody),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (!(await verifySecondFactor(user.id, c.req.valid("json").code))) {
        return c.json({ error: "That code didn't work." }, 400);
      }
      return c.json({ recoveryCodes: await newRecoveryCodes(user.id) });
    },
  )

  .post(
    "/confirm",
    requireUser,
    rateLimit(10, 60),
    vValidator(
      "json",
      v.object({
        code: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(20))),
        password: v.optional(v.pipe(v.string(), v.maxLength(200))),
      }),
    ),
    async (c) => {
      if (!(await confirmIdentity(c, c.req.valid("json")))) {
        return c.json({ error: "That didn't match. Try again." }, 400);
      }
      return c.json({ ok: true as const });
    },
  );
