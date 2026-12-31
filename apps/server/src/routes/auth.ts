import { BIO_LIMIT, normalizeBio } from "@usercue/shared";
import { Hono } from "hono";
import { deleteCookie, getCookie } from "hono/cookie";
import * as v from "valibot";
import { aiAvailable } from "../ai";
import { captchaSettings, checkCaptcha } from "../captcha";
import { brandingHidden, customCssState, seasonalTheme } from "../customize";
import { db } from "../db";
import { setupKeyError, setupKeyRequired } from "../entitlements";
import { env } from "../env";
import { errorPages } from "../errorPages";
import { bypassesMaintenance, maintenanceMessage, maintenanceState } from "../maintenance";
import { unreadMessages } from "../messages";
import {
  type AppEnv,
  embedSessionToken,
  rateLimit,
  requireUser,
  toPublicUser,
} from "../middleware";
import { onboardingPending, startOnboarding, visitorGuideEnabled } from "../onboarding";
import { noteStaffOrigin } from "../origin";
import { onlineIndicatorsEnabled } from "../presence";
import { isPrimaryOwner, setPrimaryOwner } from "../primary-owner";
import { hasRecap, openRecapYear, pastRecapYear, recapEnabled } from "../recap";
import { hasOwnerRole, hasPermission, ownerRoleId, staffRoleId } from "../roles";
import { sessionKey } from "../secret";
import { startSession } from "../session";
import { beginSignIn } from "../two-factor";
import { copyUserName } from "../userNames";
import { vValidator } from "../validator";
import {
  analyticsMeasurementId,
  assignmentMode,
  changelogFlags,
  customerTagMode,
  getWorkspace,
  guestsAllowed,
  oauthOnly,
  roadmapEnabled,
  staffPageEnabled,
  triageBoardSlugs,
  uploadLimits,
  workspaceAccent,
  workspaceBranding,
  workspaceLogos,
} from "../workspace";

const BIO_TOO_LONG = `Your bio is too long. Keep it to ${BIO_LIMIT} characters or fewer.`;

const bioSchema = v.pipe(
  v.string(),
  v.maxLength(BIO_LIMIT * 10, BIO_TOO_LONG),
  v.transform(normalizeBio),
  v.maxLength(BIO_LIMIT, BIO_TOO_LONG),
);

const credentials = v.object({
  email: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.email()),
  password: v.pipe(v.string(), v.minLength(8), v.maxLength(200)),
  captchaToken: v.optional(v.pipe(v.string(), v.maxLength(2000))),
});

const setupSchema = v.object({
  ...credentials.entries,
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(60)),
});

const firstSetupSchema = v.object({
  ...setupSchema.entries,
  setupKey: v.optional(v.pipe(v.string(), v.maxLength(200))),
});

const anyUser = db.query<{ found: boolean }>("SELECT EXISTS (SELECT 1 FROM users) AS found");
const insertUser = db.query<{ id: number }>(
  `WITH created AS (
     INSERT INTO users (email, name, password_hash, role_id) VALUES (?, ?, ?, ?) RETURNING id, role_id
   ), granted AS (
     INSERT INTO user_roles (user_id, role_id) SELECT id, role_id FROM created WHERE role_id IS NOT NULL
   )
   SELECT id FROM created`,
);
const updateProfile = db.query(
  `UPDATE users SET
     name = ?,
     name_chosen = CASE WHEN name <> ? THEN 1 ELSE name_chosen END,
     password_hash = CASE WHEN ? <> '' THEN ? ELSE password_hash END,
     avatar_url = CASE WHEN ? = 1 THEN ? ELSE avatar_url END,
     bio = COALESCE(?::text, bio)
   WHERE id = ? AND (?::text IS NULL OR password_hash = ?)`,
);
const updateEmailPreferences = db.query(
  `UPDATE users
   SET email_updates = COALESCE($updates::int, email_updates),
       email_digest = COALESCE($digest::int, email_digest)
   WHERE id = $id`,
);
const insertBoard = db.query(
  "INSERT INTO boards (slug, name) VALUES (?, ?) ON CONFLICT (slug) DO NOTHING",
);
const findUser = db.query<{ id: number; password_hash: string }>(
  "SELECT id, password_hash FROM users WHERE email = ? AND kind = 'person'",
);
const findPassword = db.query<{ password_hash: string }>(
  "SELECT password_hash FROM users WHERE id = ?",
);
const deleteSession = db.query("DELETE FROM sessions WHERE id = ?");
const findInvite = db.query<{
  id: number;
  email: string;
  expires_at: number;
  accepted_at: number | null;
}>("SELECT id, email, expires_at, accepted_at FROM invites WHERE token = ?");
const acceptInvite = db.query<{ id: number }>(
  `UPDATE invites SET accepted_at = EXTRACT(EPOCH FROM NOW())::bigint
   WHERE token = ? AND email = ? AND accepted_at IS NULL AND expires_at > EXTRACT(EPOCH FROM NOW())::bigint RETURNING id`,
);

const needsSetup = async () => !(await anyUser.get())?.found;

let dummyHash: Promise<string> | null = null;
const dummyPasswordHash = () => {
  dummyHash ??= Bun.password.hash(crypto.randomUUID());
  return dummyHash;
};

export const auth = new Hono<AppEnv>()
  .get("/me", async (c) => {
    const user = c.get("user");
    const workspace = await getWorkspace();
    const logos = await workspaceLogos(workspace);
    const branding = await workspaceBranding(workspace);
    const setupPending = !user && (await needsSetup());
    const maintenance = await maintenanceState();
    const recapOn = await recapEnabled(workspace);
    const recapYear = openRecapYear();
    return c.json({
      user: user ? { ...toPublicUser(user), owner: await hasOwnerRole(user.roles) } : null,
      identity: c.get("identity"),
      needsSetup: setupPending,
      setupKeyRequired: setupPending && setupKeyRequired(),
      allowGuestFeedback: await guestsAllowed(workspace),
      customerTags: (await customerTagMode(workspace)).allowed,
      customerTagsRequired: (await customerTagMode(workspace)).required,
      changelogEnabled: (await changelogFlags(workspace)).enabled,
      roadmapEnabled: await roadmapEnabled(workspace),
      staffPageEnabled: await staffPageEnabled(workspace),
      liveUpdates: env.liveUpdates,
      uploadLimits: await uploadLimits(workspace),
      assignmentMode: await assignmentMode(workspace),
      aiEnabled: user?.staff ? await aiAvailable(workspace) : false,
      triageBoards: user?.staff ? await triageBoardSlugs(workspace) : [],
      captcha: await captchaSettings(workspace),
      analyticsId: await analyticsMeasurementId(workspace),
      installPrompt: workspace.install_prompt === 1,
      accent: await workspaceAccent(workspace),
      logoUrl: logos.light,
      logoDarkUrl: logos.dark,
      siteName: branding.name,
      faviconUrl: branding.faviconUrl,
      hideBranding: await brandingHidden(workspace),
      errorPages: await errorPages(workspace),
      customCss: (await customCssState(workspace)).version,
      season: await seasonalTheme(workspace),
      recapEnabled: recapOn,
      recapYear,
      hasRecap: Boolean(
        user && recapOn && recapYear !== null && (await hasRecap(user.id, recapYear)),
      ),
      recapPastYear: user && recapOn ? await pastRecapYear(user.id) : null,
      unreadMessages: user ? await unreadMessages(user.id) : 0,
      onboarding: Boolean(
        user &&
          hasPermission(user.permissions, "manage_settings") &&
          (await isPrimaryOwner(user.id)) &&
          (await onboardingPending(workspace)),
      ),
      visitorGuide: await visitorGuideEnabled(workspace),
      onlineIndicators: await onlineIndicatorsEnabled(workspace),
      maintenance: maintenance.enabled
        ? { message: maintenanceMessage(maintenance), bypass: bypassesMaintenance(user) }
        : null,
    });
  })

  .patch(
    "/me",
    requireUser,
    vValidator(
      "json",
      v.object({
        name: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(60))),
        password: v.optional(v.pipe(v.string(), v.minLength(8), v.maxLength(200))),
        currentPassword: v.optional(v.pipe(v.string(), v.maxLength(200))),
        avatarUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        bio: v.optional(bioSchema),
        emailUpdates: v.optional(v.boolean()),
        emailDigest: v.optional(v.boolean()),
      }),
    ),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      const body = c.req.valid("json");
      const name = body.name?.trim() || user.name;
      if (body.avatarUrl && !/^\/api\/uploads\/[A-Za-z0-9._-]+$/.test(body.avatarUrl)) {
        return c.json({ error: "Upload a JPEG, PNG, or SVG image." }, 400);
      }
      let hash = "";
      let expectedHash: string | null = null;
      if (body.password) {
        const row = await findPassword.get(user.id);
        if (!row) return c.json({ error: "Account not found" }, 404);
        expectedHash = row.password_hash;
        if (row.password_hash) {
          const current = body.currentPassword ?? "";
          const matches =
            current.length > 0 && (await Bun.password.verify(current, row.password_hash));
          if (!matches) return c.json({ error: "Current password is incorrect." }, 400);
        }
        hash = await Bun.password.hash(body.password);
      }
      const saved = await db.transaction(async () => {
        const result = await updateProfile.run(
          name,
          name,
          hash,
          hash,
          body.avatarUrl === undefined ? 0 : 1,
          body.avatarUrl ?? "",
          body.bio ?? null,
          user.id,
          expectedHash,
          expectedHash,
        );
        if (!result.changes) return false;
        await copyUserName(user.id, user.name, name);
        if (hash) {
          const token = getCookie(c, "sid") ?? "";
          await db
            .query("DELETE FROM sessions WHERE user_id = ? AND id <> ?")
            .run(user.id, sessionKey(token));
          await db.query("DELETE FROM passkeys WHERE user_id = ?").run(user.id);
        }
        return true;
      });
      if (!saved) return c.json({ error: "Account changed. Sign in again." }, 409);
      if (body.emailUpdates !== undefined || body.emailDigest !== undefined) {
        await updateEmailPreferences.run({
          id: user.id,
          updates: body.emailUpdates === undefined ? null : Number(body.emailUpdates),
          digest: body.emailDigest === undefined ? null : Number(body.emailDigest),
        });
      }
      return c.json({
        ok: true,
        user: toPublicUser({
          ...user,
          emailUpdates: body.emailUpdates ?? user.emailUpdates,
          emailDigest: body.emailDigest ?? user.emailDigest,
          name,
          avatarUrl: body.avatarUrl === undefined ? user.avatarUrl : body.avatarUrl || null,
          hasPassword: Boolean(hash) || user.hasPassword,
        }),
      });
    },
  )

  .post("/setup", rateLimit(10, 60), vValidator("json", firstSetupSchema), async (c) => {
    if (!(await needsSetup())) return c.json({ error: "Already set up" }, 403);

    const { email, name, password, captchaToken, setupKey } = c.req.valid("json");
    const keyFailure = await setupKeyError(setupKey);
    if (keyFailure) return c.json({ error: keyFailure }, 403);
    const captchaFailure = await checkCaptcha(c, "setup", captchaToken);
    if (captchaFailure) return captchaFailure;
    const hash = await Bun.password.hash(password);
    const row = await db.transaction(async () => {
      await db.exec("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE");
      if (!(await needsSetup())) return undefined;
      const owner = await insertUser.get(email, name, hash, await ownerRoleId());
      if (!owner) throw new Error("Could not create the owner");
      await setPrimaryOwner(owner.id);
      await insertBoard.run("feature-requests", "Feature requests");
      await startOnboarding();
      return owner;
    });
    if (!row) return c.json({ error: "Already set up" }, 403);
    noteStaffOrigin(new URL(c.req.url).origin);
    await startSession(c, row.id);
    return c.json({ ok: true });
  })

  .post("/login", rateLimit(10, 60), vValidator("json", credentials), async (c) => {
    if (await oauthOnly()) {
      return c.json({ error: "Sign in with a connected account." }, 403);
    }
    const { email, password, captchaToken } = c.req.valid("json");
    const captchaFailure = await checkCaptcha(c, "login", captchaToken);
    if (captchaFailure) return captchaFailure;
    const user = await findUser.get(email);
    const matches = await Bun.password.verify(
      password,
      user?.password_hash || (await dummyPasswordHash()),
    );

    if (!user || !user.password_hash || !matches) {
      return c.json({ error: "Invalid email or password" }, 401);
    }

    const outcome = await beginSignIn(c, user.id, user.password_hash);
    if (outcome === "blocked") return c.json({ error: "Sign-in unavailable" }, 403);
    if (outcome === "challenge") return c.json({ ok: false as const, twoFactor: true as const });
    return c.json({ ok: true as const, twoFactor: false as const });
  })

  .post("/logout", async (c) => {
    const sid = getCookie(c, "sid");
    if (sid) await deleteSession.run(sessionKey(sid));
    const embedded = embedSessionToken(c);
    if (embedded) await deleteSession.run(sessionKey(embedded));
    deleteCookie(c, "sid", { path: "/" });
    return c.json({ ok: true });
  })

  .get("/invite/:token", async (c) => {
    const token = c.req.param("token");
    const row = await findInvite.get(token);
    if (!row) return c.json({ error: "This invite is invalid or has expired." }, 404);
    if (row.accepted_at) return c.json({ error: "This invite has already been used." }, 410);
    if (row.expires_at <= Math.floor(Date.now() / 1000)) {
      return c.json({ error: "This invite has expired." }, 410);
    }
    return c.json({ email: row.email });
  })

  .post("/invite/:token", rateLimit(10, 60), vValidator("json", setupSchema), async (c) => {
    const token = c.req.param("token");
    const row = await findInvite.get(token);
    if (!row || row.accepted_at || row.expires_at <= Math.floor(Date.now() / 1000)) {
      return c.json({ error: "This invite is invalid or has expired." }, 404);
    }

    const { email, name, password, captchaToken } = c.req.valid("json");
    const captchaFailure = await checkCaptcha(c, "setup", captchaToken);
    if (captchaFailure) return captchaFailure;
    if (email !== row.email) return c.json({ error: "Use the invited email address." }, 400);
    if (await findUser.get(email))
      return c.json({ error: "That email already has an account." }, 409);

    const hash = await Bun.password.hash(password);
    const created = await db.transaction(async () => {
      if (!(await acceptInvite.get(token, email))) return undefined;
      const user = await insertUser.get(email, name, hash, await staffRoleId());
      if (!user) throw new Error("Could not create the invited account");
      return user;
    });
    if (!created) return c.json({ error: "This invite is invalid or has expired." }, 410);
    await startSession(c, created.id);
    return c.json({ ok: true });
  });
