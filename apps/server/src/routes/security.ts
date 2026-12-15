import {
  EXTRA_CONFIRMATION_LABELS,
  EXTRA_CONFIRMATIONS,
  type ExtraConfirmation,
} from "@usercue/shared";
import { Hono } from "hono";
import * as v from "valibot";
import { pendingApprovalCount } from "../approval-alerts";
import { approvalRoleIds, claimApproval, pendingApprovals, reopenApproval } from "../approvals";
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
import {
  isActiveOwner,
  listOwners,
  primaryOwnerId,
  setCoOwner,
  setPrimaryOwner,
} from "../primary-owner";
import { hasOwnerRole, parsePermissions } from "../roles";
import { isOwnerAccount, saveSecuritySettings, securitySettings } from "../security-settings";
import { stepUpError } from "../two-factor";
import { vValidator } from "../validator";
import { sendResetEmail } from "./password";
import {
  assignRoles,
  findPerson,
  findRole,
  inviteStaff,
  lockOwnerRole,
  protectOwner,
  type RoleRow,
} from "./settings";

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
    owners: owner ? await listOwners({ includeSuspended: true }) : [],
    approvals: owner ? await pendingApprovals() : [],
  };
}

function confirmationNote(extra: ExtraConfirmation[] | undefined) {
  if (!extra) return "";
  const labels = EXTRA_CONFIRMATIONS.filter((key) => extra.includes(key)).map((key) =>
    EXTRA_CONFIRMATION_LABELS[key].toLowerCase(),
  );
  return `. Extra confirmations: ${labels.length ? labels.join(", ") : "none"}`;
}

const idParam = v.object({ id: v.pipe(v.string(), v.regex(/^\d{1,9}$/)) });

export const security = new Hono<AppEnv>()
  .get("/", requireTeam, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    return c.json(await securityPayload(user));
  })

  .get("/approvals/count", requireTeam, async (c) => {
    const user = c.get("user");
    const owner = Boolean(user && (await hasOwnerRole(user.roles)));
    return c.json({ pending: owner ? await pendingApprovalCount() : 0 });
  })

  .patch(
    "/",
    requireUser,
    vValidator(
      "json",
      v.object({
        staffResetNeedsOwner: v.optional(v.boolean()),
        requireTwoFactorStaff: v.optional(v.boolean()),
        ownerApproval: v.optional(v.boolean()),
        extraConfirmations: v.optional(
          v.pipe(v.array(v.picklist(EXTRA_CONFIRMATIONS)), v.maxLength(EXTRA_CONFIRMATIONS.length)),
        ),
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
      if (patch.extraConfirmations !== undefined) {
        const stale = await stepUpError(c);
        if (stale) return stale;
      }
      await saveSecuritySettings(patch);
      await recordAudit(
        c,
        "settings.security",
        `Changed security settings: ${Object.keys(patch).join(", ")}${confirmationNote(patch.extraConfirmations)}`,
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
      if (
        parsePermissions(person.permissions).includes("dashboard") &&
        (await securitySettings()).staffResetNeedsOwner &&
        !(await isOwnerAccount(actor))
      ) {
        return c.json({ error: "Only an owner can create a reset link for a staff member." }, 403);
      }
      const origin = emailOrigin(publicOrigin(c));
      if (!origin) {
        return c.json(
          {
            error:
              "Set the workspace address with PUBLIC_URL or USERCUE_DOMAIN before creating reset links.",
          },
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
    "/approvals/:id/:decision",
    requireUser,
    vValidator(
      "param",
      v.object({
        id: v.pipe(v.string(), v.regex(/^\d{1,9}$/)),
        decision: v.picklist(["approve", "reject"]),
      }),
    ),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (!(await isOwnerAccount(user))) {
        return c.json({ error: "Only an owner can approve staff changes." }, 403);
      }
      const { decision } = c.req.valid("param");
      const id = Number(c.req.valid("param").id);
      if (decision === "approve") {
        const stale = await stepUpError(c);
        if (stale) return stale;
      }
      const row = await claimApproval(
        id,
        decision === "approve" ? "approved" : "rejected",
        user.id,
      );
      if (!row) return c.json({ error: "This request was already handled." }, 404);
      if (decision === "reject") {
        await recordAudit(c, "staff.approval_rejected", `Rejected: ${row.summary}`);
        return c.json(await securityPayload(user));
      }
      if (row.kind === "invite") {
        const result = await inviteStaff(c, row.email);
        if (!result.ok) {
          await reopenApproval(id);
          return result;
        }
      } else {
        const person = row.target_id ? await findPerson.get(row.target_id) : undefined;
        const found = await Promise.all(approvalRoleIds(row).map((rid) => findRole.get(rid)));
        const roles = found.filter((role): role is RoleRow => Boolean(role));
        if (!person || !roles.length || roles.length !== found.length) {
          await reopenApproval(id);
          return c.json({ error: "This person or one of the roles no longer exists." }, 404);
        }
        const denied = await protectOwner(c, person, !(await hasOwnerRole(roles)));
        if (denied) {
          await reopenApproval(id);
          return denied;
        }
        const blocked = await assignRoles(person, roles);
        if (blocked) {
          await reopenApproval(id);
          return c.json(blocked, 403);
        }
      }
      await recordAudit(c, "staff.approval_approved", `Approved: ${row.summary}`);
      return c.json(await securityPayload(user));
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
        await setCoOwner(userId, false);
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
  )

  .put(
    "/co-owners/:id",
    requireUser,
    vValidator("param", idParam),
    vValidator("json", v.object({ coOwner: v.boolean() })),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const id = Number(c.req.valid("param").id);
      const { coOwner } = c.req.valid("json");
      const stale = await stepUpError(c);
      if (stale) return stale;
      const outcome = await db.transaction(async () => {
        await lockOwnerRole.get();
        await lockWorkspace.get();
        if ((await primaryOwnerId()) !== user.id) return "not-primary" as const;
        if (!coOwner) {
          return (await setCoOwner(id, false)) ? ("ok" as const) : ("not-co-owner" as const);
        }
        if (id === user.id || !(await isActiveOwner(id))) return "not-owner" as const;
        await setCoOwner(id, true);
        return "ok" as const;
      });
      if (outcome === "not-primary") {
        return c.json({ error: "Only the primary owner can choose co-owners." }, 403);
      }
      if (outcome === "not-owner") {
        return c.json({ error: "Pick another active owner to make a co-owner." }, 400);
      }
      if (outcome === "not-co-owner") {
        return c.json({ error: "This person isn't a co-owner." }, 400);
      }
      const name = (await findName.get(id))?.name ?? `user #${id}`;
      await recordAudit(
        c,
        "user.co_owner",
        coOwner ? `Made ${name} a co-owner` : `Removed ${name} as a co-owner`,
      );
      return c.json(await securityPayload(user));
    },
  );
