import { vValidator } from "@hono/valibot-validator";
import { Hono } from "hono";
import * as v from "valibot";
import { recordAudit } from "../audit";
import { db } from "../db";
import { emailEnabled } from "../mail";
import {
  type AppEnv,
  rateLimit,
  requirePermission,
  requireTeam,
  requireUser,
  type SessionUser,
} from "../middleware";
import { publicOrigin } from "../oauth";
import { emailOrigin } from "../origin";
import { createResetToken, RESET_TTL, resetUrl } from "../password-reset";
import { isActiveOwner, listOwners, primaryOwnerId, setPrimaryOwner } from "../primary-owner";
import { hasOwnerRole } from "../roles";
import { isOwnerAccount, saveSecuritySettings, securitySettings } from "../security-settings";
import { stepUpError } from "../two-factor";
import { sendResetEmail } from "./password";
import { findPerson, protectOwner } from "./settings";

const lockWorkspace = db.query("SELECT id FROM workspace WHERE id = 1 FOR UPDATE");
const findName = db.query<{ name: string }>("SELECT name FROM users WHERE id = ?");

async function securityPayload(user: SessionUser) {
  const primary = await primaryOwnerId();
  const owner = await hasOwnerRole(user.roles);
  return {
    ...(await securitySettings()),
    emailEnabled: await emailEnabled(),
    primaryOwnerId: primary,
    isPrimaryOwner: primary === user.id,
    isOwner: owner,
    owners: owner ? await listOwners() : [],
  };
}

const idParam = v.object({ id: v.pipe(v.string(), v.regex(/^\d{1,9}$/)) });

export const security = new Hono<AppEnv>()
  .get("/", requireTeam, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    return c.json(await securityPayload(user));
  })

  .patch(
    "/",
    requireUser,
    vValidator(
      "json",
      v.object({
        staffResetNeedsOwner: v.optional(v.boolean()),
        requireTwoFactorStaff: v.optional(v.boolean()),
      }),
    ),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (!(await isOwnerAccount(user))) {
        return c.json({ error: "Only an owner can change security settings." }, 403);
      }
      const patch = c.req.valid("json");
      if (patch.requireTwoFactorStaff && user.hasPassword && !user.twoFactor) {
        return c.json(
          { error: "Turn on two-factor for your own account first, in Account settings." },
          400,
        );
      }
      await saveSecuritySettings(patch);
      await recordAudit(
        c,
        "settings.security",
        `Changed security settings: ${Object.keys(patch).join(", ")}`,
      );
      return c.json(await securityPayload(user));
    },
  )

  .post(
    "/users/:id/reset-link",
    requirePermission("manage_users", "manage_staff"),
    rateLimit(10, 60),
    vValidator("param", idParam),
    async (c) => {
      const actor = c.get("user");
      if (!actor) return c.json({ error: "Unauthorized" }, 401);
      const id = Number(c.req.valid("param").id);
      if (id === actor.id) {
        return c.json({ error: "Change your own password from your account settings." }, 400);
      }
      const person = await findPerson.get(id);
      if (!person) return c.json({ error: "User not found" }, 404);
      if (person.suspended) return c.json({ error: "Restore this account first." }, 400);
      if (!person.email) {
        return c.json({ error: "This account signs in with a connected account." }, 400);
      }
      const denied = await protectOwner(c, person, false);
      if (denied) return denied;
      const origin = emailOrigin(publicOrigin(c));
      if (!origin) {
        return c.json(
          { error: "Set the workspace address with PUBLIC_URL before creating reset links." },
          503,
        );
      }
      const token = await createResetToken(person.id, actor.id);
      const url = resetUrl(origin, token);
      await recordAudit(c, "user.reset_link", `Created a password reset link for ${person.name}`);
      if (await emailEnabled()) {
        const result = await sendResetEmail(person.email, url);
        if (result.sent) return c.json({ emailed: true as const, url: null, expiresIn: RESET_TTL });
      }
      return c.json({ emailed: false as const, url, expiresIn: RESET_TTL });
    },
  )

  .post(
    "/primary-owner",
    requireUser,
    vValidator("json", v.object({ userId: v.pipe(v.number(), v.integer(), v.minValue(1)) })),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const { userId } = c.req.valid("json");
      const stale = await stepUpError(c);
      if (stale) return stale;
      const outcome = await db.transaction(async () => {
        await lockWorkspace.get();
        if ((await primaryOwnerId()) !== user.id) return "not-primary" as const;
        if (userId === user.id) return "not-owner" as const;
        if (!(await isActiveOwner(userId))) return "not-owner" as const;
        await setPrimaryOwner(userId);
        return "ok" as const;
      });
      if (outcome === "not-primary") {
        return c.json({ error: "Only the primary owner can hand over primary ownership." }, 403);
      }
      if (outcome === "not-owner") {
        return c.json({ error: "Pick an active owner to become the primary owner." }, 400);
      }
      const name = (await findName.get(userId))?.name ?? `user #${userId}`;
      await recordAudit(c, "user.primary_owner", `Made ${name} the primary owner`);
      return c.json(await securityPayload(user));
    },
  );
