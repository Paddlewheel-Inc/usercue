import {
  ACCENT_IDS,
  API_KEY_EXPIRIES,
  API_KEY_EXPIRY_LABELS,
  ASSIGNMENT_MODES,
  CAPTCHA_KEYED_PROVIDERS,
  CAPTCHA_PROVIDERS,
  isHexColor,
  LIMITS,
  PERMISSION_META,
  PERMISSIONS,
  type Permission,
  SITE_LIMITS,
  UPLOAD_LIMIT_MB,
  VOTE_LIMIT_MAX,
} from "@usercue/shared";
import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import * as v from "valibot";
import { expiryFrom, isExpired } from "../apikey-expiry";
import { needsOwnerApproval, queueInvite, queueRoleChange } from "../approvals";
import { recordAudit } from "../audit";
import { activeProvider, captchaProviderDetails, captchaSettings } from "../captcha";
import { unsubscribeUser } from "../changelogSubscribers";
import { db } from "../db";
import { planSnapshot, withinPlanLimit } from "../entitlements";
import { env } from "../env";
import { roleIconError } from "../icons";
import { inboundActivity } from "../inbound";
import { IP_RULE_LIMIT, parseIpRules, readIpRules } from "../ip-allow";
import {
  emailEnabled,
  emailTestActivity,
  noteEmailTest,
  postboundEnabled,
  postboundStatus,
  sendEmail,
  sendInviteEmail,
} from "../mail";
import { emailKindEnabled } from "../mailpolicy";
import {
  type AppEnv,
  randomToken,
  rateLimit,
  requireKeyAdmin,
  requirePermission,
  requireTeam,
  type SessionUser,
} from "../middleware";
import {
  discordConfigured,
  isDiscordWebhook,
  isSlackWebhook,
  isTeamsWebhook,
  slackConfigured,
  teamsConfigured,
} from "../notify";
import { publicOrigin } from "../oauth";
import { emailOrigin, jobOrigin } from "../origin";
import { isPrimaryOwner, primaryOwnerId } from "../primary-owner";
import {
  countRolePeopleOnly,
  countRoleUsers,
  countWithPermission,
  encodePermissions,
  hasOwnerRole,
  hasPermission,
  memberRoleId,
  parsePermissions,
  readRoles,
  setUserRoles,
  staffRoleId,
  userPermissionsSql,
  userRoleIds,
  userRolesSql,
} from "../roles";
import { hashSecret } from "../secret";
import { smtpConfigured, smtpPasswordSource } from "../smtp";
import { optionalStepUpError, stepUpError } from "../two-factor";
import { vValidator } from "../validator";
import { userStaffSql } from "../visibility";
import { warningCounts } from "../warnings";
import { parseWebhookUrl } from "../webhooks";
import {
  getWorkspace,
  parseAccent,
  parseAssignmentMode,
  saveBranding,
  saveWorkspace,
  triageBoardChoices,
} from "../workspace";

const INVITE_TTL = 60 * 60 * 24 * 7;
const BOT_ELSEWHERE = "This is a bot. Change it in Settings, Bots.";
export const allowedIpsInput = v.pipe(
  v.array(v.pipe(v.string(), v.maxLength(64))),
  v.maxLength(IP_RULE_LIMIT, `Add up to ${IP_RULE_LIMIT} addresses or ranges.`),
);
export const ipRuleError = (value: string) =>
  `“${value}” is not an IP address or CIDR range, like 203.0.113.7 or 2001:db8::/32.`;
export const KEY_NOT_REGENERATED =
  "This key has expired or no longer exists. Create a new key instead.";
const countEnabledProviders = db.query<{ n: number }>(
  "SELECT COUNT(*)::int AS n FROM oauth_providers WHERE enabled = 1",
);
const countTags = db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM tags");

interface ApiKeyRow {
  id: number;
  user_id: number;
  name: string;
  permissions: string;
  created_at: number;
  last_modified_at: number;
  last_used_at: number | null;
  expires_at: number | null;
  allowed_ips: string;
}

interface ApiKeyListRow extends ApiKeyRow {
  created_by_name: string;
  created_by_avatar: string | null;
}

const listApiKeys = db.query<ApiKeyListRow>(
  `SELECT k.id, k.user_id, k.name, k.permissions, k.created_at, k.last_modified_at, k.last_used_at,
          k.expires_at, k.allowed_ips, u.name AS created_by_name, u.avatar_url AS created_by_avatar
   FROM api_keys k
   JOIN users u ON u.id = k.user_id
   WHERE k.user_id = ?
   ORDER BY k.created_at DESC, k.id DESC`,
);
const listAllApiKeys = db.query<ApiKeyListRow>(
  `SELECT k.id, k.user_id, k.name, k.permissions, k.created_at, k.last_modified_at, k.last_used_at,
          k.expires_at, k.allowed_ips, u.name AS created_by_name, u.avatar_url AS created_by_avatar
   FROM api_keys k
   JOIN users u ON u.id = k.user_id
   ORDER BY k.created_at DESC, k.id DESC`,
);
const insertApiKey = db.query<ApiKeyRow>(
  `INSERT INTO api_keys (user_id, name, key_hash, prefix, permissions, expires_at, allowed_ips)
   VALUES (?, ?, ?, '', ?, ?::bigint, ?)
   RETURNING id, user_id, name, permissions, created_at, last_modified_at, last_used_at, expires_at,
             allowed_ips`,
);
const updateApiKey = db.query<ApiKeyRow>(
  `UPDATE api_keys
   SET permissions = COALESCE(?::text, permissions),
       expires_at = CASE WHEN ?::int = 1 THEN ?::bigint ELSE expires_at END,
       allowed_ips = COALESCE(?::text, allowed_ips),
       last_modified_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ? AND user_id = ?
   RETURNING id, user_id, name, permissions, created_at, last_modified_at, last_used_at, expires_at,
             allowed_ips`,
);
const regenerateApiKey = db.query<ApiKeyRow>(
  `UPDATE api_keys
   SET key_hash = ?, last_used_at = NULL,
       last_modified_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ? AND user_id = ?
     AND (expires_at IS NULL OR expires_at > EXTRACT(EPOCH FROM NOW())::BIGINT)
   RETURNING id, user_id, name, permissions, created_at, last_modified_at, last_used_at, expires_at,
             allowed_ips`,
);
const deleteApiKey = db.query<{ id: number }>(
  "DELETE FROM api_keys WHERE id = ? AND user_id = ? RETURNING id",
);
const deleteAnyApiKey = db.query<{ id: number }>("DELETE FROM api_keys WHERE id = ? RETURNING id");

function serializeApiKey(
  row: ApiKeyRow,
  createdBy: { name: string; avatarUrl: string | null },
  canRevoke: boolean,
) {
  return {
    id: row.id,
    ownerId: row.user_id,
    canRevoke,
    name: row.name,
    permissions: parsePermissions(row.permissions),
    createdAt: row.created_at,
    lastModifiedAt: row.last_modified_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    expired: isExpired(row.expires_at),
    allowedIps: readIpRules(row.allowed_ips),
    createdBy,
  };
}

interface StaffRow {
  id: number;
  email: string;
  name: string;
  avatar_url: string | null;
  created_at: number;
  role_id: number | null;
  role_name: string | null;
  roles: unknown;
}

interface InviteRow {
  id: number;
  token: string;
  email: string;
  created_at: number;
  expires_at: number;
  accepted_at: number | null;
  email_sent: number;
}

export interface UserListRow {
  id: number;
  email: string | null;
  name: string;
  avatar_url: string | null;
  bio: string;
  created_at: number;
  suspended: number;
  co_owner: number;
  kind: string;
  role_id: number | null;
  role_name: string | null;
  permissions: string | null;
  roles: unknown;
}

export interface RoleRow {
  id: number;
  name: string;
  locked: number;
  permissions: string;
  icon_url: string;
}

const listStaff = db.query<StaffRow>(
  `SELECT u.id, u.email, u.name, u.avatar_url, u.created_at, u.role_id, r.name AS role_name,
          ${userRolesSql("u.id")} AS roles
   FROM users u
   LEFT JOIN roles r ON r.id = u.role_id
   WHERE u.kind = 'person' AND ${userStaffSql("u.id")}
   ORDER BY u.created_at, u.id`,
);
const listUsers = db.query<UserListRow>(
  `SELECT u.id, u.email, u.name, u.avatar_url, u.bio, u.created_at, u.suspended, u.co_owner,
          u.kind, u.role_id,
          r.name AS role_name,
          ${userPermissionsSql("u.id")} AS permissions, ${userRolesSql("u.id")} AS roles
   FROM users u
   LEFT JOIN roles r ON r.id = u.role_id
   WHERE u.kind = 'person'
   ORDER BY u.created_at DESC, u.id DESC`,
);
export const findPerson = db.query<UserListRow>(
  `SELECT u.id, u.email, u.name, u.avatar_url, u.bio, u.created_at, u.suspended, u.co_owner,
          u.kind, u.role_id,
          r.name AS role_name,
          ${userPermissionsSql("u.id")} AS permissions, ${userRolesSql("u.id")} AS roles
   FROM users u
   LEFT JOIN roles r ON r.id = u.role_id
   WHERE u.id = ?`,
);
const findUserByEmail = db.query<{ id: number }>("SELECT id FROM users WHERE email = ?");
export const lockOwnerRole = db.query("SELECT id FROM roles WHERE key = 'owner' FOR NO KEY UPDATE");
const activeOwners = db.query<{ n: number }>(
  `SELECT COUNT(*)::int AS n FROM user_roles ur
   JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id
   WHERE r.key = 'owner' AND u.suspended = 0`,
);
const deleteUser = db.query("DELETE FROM users WHERE id = ?");
const setSuspended = db.query("UPDATE users SET suspended = ? WHERE id = ?");
const clearBio = db.query("UPDATE users SET bio = '' WHERE id = ?");

const listRoles = db.query<RoleRow>(
  "SELECT id, name, locked, permissions, icon_url FROM roles ORDER BY position, id",
);
export const findRole = db.query<RoleRow>(
  "SELECT id, name, locked, permissions, icon_url FROM roles WHERE id = ?",
);
const findRoleByName = db.query<{ id: number }>(
  "SELECT id FROM roles WHERE lower(name) = lower(?)",
);
const insertRole = db.query<RoleRow>(
  `INSERT INTO roles (name, locked, permissions, icon_url, position)
   VALUES (?, 0, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM roles))
   RETURNING id, name, locked, permissions, icon_url`,
);
const updateRole = db.query<RoleRow>(
  "UPDATE roles SET name = ?, permissions = ?, icon_url = ? WHERE id = ? RETURNING id, name, locked, permissions, icon_url",
);
const deleteRole = db.query("DELETE FROM roles WHERE id = ? AND locked = 0");
const setRolePosition = db.query("UPDATE roles SET position = ? WHERE id = ?");

const listInvites = db.query<InviteRow>(
  `SELECT id, token, email, created_at, expires_at, accepted_at, email_sent
   FROM invites
   WHERE accepted_at IS NULL AND expires_at > ?
   ORDER BY created_at DESC`,
);
const findInviteByEmail = db.query<InviteRow>(
  `SELECT id, token, email, created_at, expires_at, accepted_at, email_sent
   FROM invites
   WHERE email = ? AND accepted_at IS NULL AND expires_at > ?`,
);
const insertInvite = db.query<InviteRow>(
  `INSERT INTO invites (token, email, invited_by, expires_at)
   VALUES (?, ?, ?, ?)
   RETURNING id, token, email, created_at, expires_at, accepted_at, email_sent`,
);
const refreshInvite = db.query<InviteRow>(
  `UPDATE invites SET token = ?, expires_at = ?, email_sent = ?, created_at = EXTRACT(EPOCH FROM NOW())::BIGINT
   WHERE id = ?
   RETURNING id, token, email, created_at, expires_at, accepted_at, email_sent`,
);
const markInviteSent = db.query("UPDATE invites SET email_sent = 1 WHERE id = ?");
const deleteInvite = db.query("DELETE FROM invites WHERE id = ? AND accepted_at IS NULL");

function inviteUrl(origin: string, token: string) {
  return `${origin}/join/${token}`;
}

function serializeInvite(origin: string, row: InviteRow) {
  return {
    id: row.id,
    email: row.email,
    url: inviteUrl(origin, row.token),
    expiresAt: row.expires_at,
    emailSent: row.email_sent === 1,
  };
}

function isStaffRow(row: { permissions: string | null }) {
  return parsePermissions(row.permissions).includes("dashboard");
}

function serializeUser(row: UserListRow) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarUrl: row.avatar_url || null,
    bio: row.bio,
    createdAt: row.created_at,
    suspended: row.suspended === 1,
    coOwner: row.co_owner === 1,
    roleId: row.role_id,
    roleName: row.role_name,
    roles: readRoles(row.roles),
    staff: isStaffRow(row),
  };
}

function serializeRole(row: RoleRow, userCount = 0) {
  return {
    id: row.id,
    name: row.name,
    locked: row.locked === 1,
    permissions: parsePermissions(row.permissions),
    iconUrl: row.icon_url || null,
    userCount,
  };
}

async function snapshot(origin: string, includeStaff: boolean) {
  const workspace = await getWorkspace();
  const postbound = await postboundStatus(workspace);
  const now = Math.floor(Date.now() / 1000);
  return {
    allowGuestFeedback: workspace.allow_guest_feedback === 1,
    changelogEnabled: workspace.changelog_enabled === 1,
    changelogComments: workspace.changelog_comments === 1,
    changelogReactions: workspace.changelog_reactions === 1,
    installPrompt: workspace.install_prompt === 1,
    roadmapEnabled: workspace.roadmap_enabled === 1,
    taskOnPlanned: workspace.task_on_planned === 1,
    taskOnProgress: workspace.task_on_progress === 1,
    changelogRssUrl: workspace.changelog_enabled === 1 ? `${origin}/api/changelog/rss` : null,
    assignmentMode: parseAssignmentMode(workspace.assignment_mode),
    accent: parseAccent(workspace.accent),
    logoUrl: workspace.logo_url.trim() || null,
    logoDarkUrl: workspace.logo_dark_url.trim() || null,
    siteName: workspace.site_name.trim() || null,
    siteDescription: workspace.site_description.trim() || null,
    faviconUrl: workspace.favicon_url.trim() || null,
    shareImageUrl: workspace.share_image_url.trim() || null,
    postbound: {
      configured: postbound.ready,
      enabled: await postboundEnabled(workspace),
      from: workspace.postbound_from || env.postboundFrom || null,
      keyReady: postbound.key,
      fromReady: postbound.from,
      keyHash: workspace.postbound_key_hash ? workspace.postbound_key_hash.slice(0, 12) : null,
      fromEnv: !workspace.postbound_key_cipher && postbound.ready,
    },
    emailTest: emailTestActivity(),
    smtp: {
      configured: await smtpConfigured(workspace),
      enabled: workspace.smtp_enabled === 1,
      host: workspace.smtp_host || env.smtpHost || null,
      port: workspace.smtp_host ? workspace.smtp_port : env.smtpPort,
      user: workspace.smtp_host ? workspace.smtp_user : env.smtpUser,
      from: workspace.smtp_from || env.smtpFrom || null,
      secure: workspace.smtp_host ? workspace.smtp_secure === 1 : env.smtpSecure,
      passConfigured: smtpPasswordSource(workspace) !== null,
      fromEnv: !workspace.smtp_host && Boolean(env.smtpHost || env.smtpFrom),
    },
    discord: {
      configured: await discordConfigured(workspace),
      enabled: workspace.discord_enabled === 1,
      keyHash: workspace.discord_webhook_hash ? workspace.discord_webhook_hash.slice(0, 12) : null,
      changelog: workspace.discord_changelog === 1,
      split: workspace.discord_split === 1,
      changelogConfigured: Boolean(workspace.discord_changelog_cipher),
    },
    teams: {
      configured: await teamsConfigured(workspace),
      enabled: workspace.teams_enabled === 1,
      keyHash: workspace.teams_webhook_hash ? workspace.teams_webhook_hash.slice(0, 12) : null,
      changelog: workspace.teams_changelog === 1,
      split: workspace.teams_split === 1,
      changelogConfigured: Boolean(workspace.teams_changelog_cipher),
    },
    slack: {
      configured: await slackConfigured(workspace),
      enabled: workspace.slack_enabled === 1,
      keyHash: workspace.slack_webhook_hash ? workspace.slack_webhook_hash.slice(0, 12) : null,
      changelog: workspace.slack_changelog === 1,
      split: workspace.slack_split === 1,
      changelogConfigured: Boolean(workspace.slack_changelog_cipher),
    },
    notifyVoters: workspace.notify_voters === 1,
    voteLimit: workspace.vote_limit,
    uploadLimitEnabled: workspace.upload_limit_enabled === 1,
    uploadLimitImageMb: workspace.upload_limit_image_mb,
    uploadLimitVideoMb: workspace.upload_limit_video_mb,
    triage: { enabled: workspace.triage_enabled === 1, boards: await triageBoardChoices() },
    digest: {
      enabled: workspace.digest_enabled === 1,
      day: workspace.digest_day,
      hour: workspace.digest_hour,
      ready: Boolean(jobOrigin()) && (await emailEnabled(workspace)),
    },
    inbound: {
      enabled: workspace.inbound_enabled === 1,
      configured: Boolean(workspace.inbound_secret_cipher),
      keyHash: workspace.inbound_secret_hash ? workspace.inbound_secret_hash.slice(0, 12) : null,
      url: `${origin}/api/inbound/postbound`,
      postboundReady: postbound.ready,
      postboundKeyReady: postbound.key,
      postboundFromReady: postbound.from,
      last: inboundActivity(),
    },
    ai: {
      enabled: workspace.ai_enabled === 1,
      configured: Boolean(workspace.ai_base_url && workspace.ai_model),
      baseUrl: workspace.ai_base_url || null,
      model: workspace.ai_model || null,
      keyHash: workspace.ai_key_hash ? workspace.ai_key_hash.slice(0, 12) : null,
    },
    captcha: {
      ...(await captchaSettings(workspace)),
      providers: captchaProviderDetails(workspace),
    },
    analytics: { enabled: workspace.analytics_enabled === 1, id: workspace.analytics_id || null },
    oauthOnly: workspace.oauth_only === 1,
    customerTags: workspace.customer_tags === 1,
    customerTagsRequired: workspace.customer_tags === 1 && workspace.customer_tags_required === 1,
    staff: includeStaff
      ? (await listStaff.all()).map((row) => ({
          id: row.id,
          email: row.email,
          name: row.name,
          avatarUrl: row.avatar_url || null,
          createdAt: row.created_at,
          roleName: row.role_name,
          roles: readRoles(row.roles),
        }))
      : [],
    invites: includeStaff
      ? (await listInvites.all(now)).map((row) => serializeInvite(origin, row))
      : [],
    plan: await planSnapshot(),
  };
}

async function rolesPayload() {
  const roles = await listRoles.all();
  const counts = await Promise.all(roles.map((role) => countRoleUsers(role.id)));
  return {
    roles: roles.map((role, i) => serializeRole(role, counts[i] ?? 0)),
    catalog: PERMISSIONS.map((id) => ({ id, ...PERMISSION_META[id] })),
  };
}

const MEASUREMENT_ID = /^(G-[A-Z0-9]{4,20})?$/i;

const permissionList = v.pipe(
  v.array(v.picklist(PERMISSIONS)),
  v.transform((items) => [...new Set(items)] as Permission[]),
);

const accentValue = v.pipe(
  v.string(),
  v.trim(),
  v.check(
    (value) => ACCENT_IDS.some((id) => id === value) || isHexColor(value),
    "Pick a preset or a #rrggbb hex colour.",
  ),
);

const uploadUrl = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(200),
  v.check(
    (value) => !value || /^\/api\/uploads\/[A-Za-z0-9._-]+$/.test(value),
    "Use an uploaded image.",
  ),
);

export function manageAccounts(permission: Permission) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const actor = c.get("user");
    if (!actor) return c.json({ error: "Unauthorized" }, 401);
    if (!actor.permissions.includes(permission)) return c.json({ error: "Forbidden" }, 403);
    return db.transaction(async () => {
      await lockOwnerRole.get();
      const current = await findPerson.get(actor.id);
      if (!current || current.suspended) return c.json({ error: "Forbidden" }, 403);
      const held = parsePermissions(current.permissions);
      const permissions = actor.permissions.filter((p) => held.includes(p));
      if (!permissions.includes(permission)) return c.json({ error: "Forbidden" }, 403);
      c.set("user", { ...actor, roles: readRoles(current.roles), permissions });
      await next();
      if (c.error) throw c.error;
    });
  });
}

async function canManageOwners(actor: SessionUser | null): Promise<boolean> {
  return Boolean(
    actor &&
      PERMISSIONS.every((p) => actor.permissions.includes(p)) &&
      (await hasOwnerRole(actor.roles)),
  );
}

function beyondActor(actor: SessionUser | null, permissions: readonly Permission[]): boolean {
  return !actor || permissions.some((permission) => !actor.permissions.includes(permission));
}

export async function protectOwner(
  c: Context<AppEnv>,
  person: UserListRow,
  removingAccess: boolean,
) {
  const actorId = c.get("user")?.id;
  if (person.id !== actorId && (await isPrimaryOwner(person.id))) {
    return c.json({ error: "Only the primary owner can change the primary owner's account." }, 403);
  }
  const owner = await hasOwnerRole(readRoles(person.roles));
  const coOwner = owner && person.co_owner === 1;
  if (coOwner && person.id !== actorId && !(await isPrimaryOwner(actorId))) {
    return c.json({ error: "Only the primary owner can change a co-owner's account." }, 403);
  }
  if (beyondActor(c.get("user"), parsePermissions(person.permissions))) {
    return c.json({ error: "You can only manage accounts whose permissions you also have." }, 403);
  }
  if (!owner) return;
  if (!(await canManageOwners(c.get("user")))) {
    return c.json({ error: "Only an owner can change another owner's account." }, 403);
  }
  if (removingAccess && !person.suspended && ((await activeOwners.get())?.n ?? 0) <= 1) {
    return c.json({ error: "The workspace needs at least one active owner." }, 400);
  }
}

export async function assignRoles(person: UserListRow, roles: RoleRow[]) {
  const grantsStaff =
    roles.some((role) => parsePermissions(role.permissions).includes("dashboard")) &&
    !isStaffRow(person);
  const outcome = await withinPlanLimit("staffSeats", grantsStaff ? 1 : 0, () =>
    setUserRoles(
      person.id,
      roles.map((role) => role.id),
    ),
  );
  return "blocked" in outcome ? outcome.blocked : null;
}

export async function inviteStaff(c: Context<AppEnv>, email: string) {
  const existing = await findUserByEmail.get(email);
  if (existing) {
    const person = await findPerson.get(existing.id);
    if (person && isStaffRow(person)) {
      return c.json({ error: "That email already has a staff account." }, 409);
    }
    const stale = await stepUpError(c);
    if (stale) return stale;
    const staffId = await staffRoleId();
    const memberId = await memberRoleId();
    const kept = (await userRoleIds(existing.id)).filter((roleId) => roleId !== memberId);
    const promotion = await withinPlanLimit("staffSeats", 1, () =>
      setUserRoles(existing.id, [...kept, staffId]),
    );
    if ("blocked" in promotion) return c.json(promotion.blocked, 403);
    const fresh = await findPerson.get(existing.id);
    await recordAudit(c, "staff.promoted", `Added ${email} to staff`);
    return c.json({
      promoted: true,
      email,
      name: fresh?.name ?? person?.name ?? email,
    });
  }

  const origin = emailOrigin(publicOrigin(c));
  if (!origin)
    return c.json(
      {
        error:
          "Set the workspace address with PUBLIC_URL or USERCUE_DOMAIN before sending invitations.",
      },
      503,
    );
  const now = Math.floor(Date.now() / 1000);
  const token = randomToken(24);
  const invitedBy = c.get("user")?.id ?? null;
  const alreadyPending = Boolean(await findInviteByEmail.get(email, now));
  const outcome = await withinPlanLimit("staffSeats", alreadyPending ? 0 : 1, async () => {
    const pending = await findInviteByEmail.get(email, now);
    return pending
      ? await refreshInvite.get(token, now + INVITE_TTL, 0, pending.id)
      : await insertInvite.get(token, email, invitedBy, now + INVITE_TTL);
  });
  if ("blocked" in outcome) return c.json(outcome.blocked, 403);
  const row = outcome.result;
  if (!row) return c.json({ error: "Could not create the invite." }, 500);
  await recordAudit(c, "staff.invited", `Invited ${email} to the workspace`);

  const emailing = (await emailEnabled()) && (await emailKindEnabled("invite"));
  if (emailing) {
    void sendInviteEmail(email, inviteUrl(origin, row.token))
      .then(async (result) => {
        if (result.sent) await markInviteSent.run(row.id);
        else console.error("Could not send invite email:", result.error);
      })
      .catch((error: unknown) => {
        console.error("Could not send invite email:", error);
      });
  }

  return c.json({
    ...serializeInvite(origin, row),
    emailSent: false,
    emailing,
  });
}

export const settings = new Hono<AppEnv>()
  .get("/", requireTeam, async (c) => {
    const user = c.get("user");
    return c.json(
      await snapshot(
        publicOrigin(c),
        Boolean(user && hasPermission(user.permissions, "manage_staff")),
      ),
    );
  })

  .post("/email/test", requirePermission("manage_settings"), rateLimit(5, 60), async (c) => {
    const to = c.get("user")?.email?.trim();
    if (!to) return c.json({ error: "Add an email address to your account first." }, 400);

    const result = await sendEmail({
      to,
      subject: "UserCue test email",
      html: `<div style="font-family:ui-sans-serif,system-ui,sans-serif;max-width:440px;margin:0 auto;padding:32px 8px;color:#18181b">
  <p style="font-size:16px;font-weight:600;margin:0 0 8px">Email is working</p>
  <p style="font-size:14px;line-height:1.5;color:#52525b;margin:0">
    This is a test email from UserCue. If you received it, email delivery is set up correctly.
  </p>
</div>`,
    });
    const ok = result.sent;
    const message = ok ? `Sent to ${to}.` : (result.error ?? "Could not send the test email");
    noteEmailTest({ at: Math.floor(Date.now() / 1000), ok, message, to });
    if (!ok) return c.json({ error: message }, 502);
    await recordAudit(c, "email.test_sent", `Sent a test email to ${to}`);
    return c.json({ ok: true, to });
  })

  .get("/api-keys", requireTeam, async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
    const owner = await hasOwnerRole(user.roles);
    const seeAll = owner || user.permissions.includes("manage_settings");
    const rows = seeAll ? await listAllApiKeys.all() : await listApiKeys.all(user.id);
    return c.json(
      rows.map((row) =>
        serializeApiKey(
          row,
          {
            name: row.created_by_name,
            avatarUrl: row.created_by_avatar,
          },
          owner || row.user_id === user.id,
        ),
      ),
    );
  })

  .post(
    "/api-keys",
    requireTeam,
    requireKeyAdmin,
    vValidator(
      "json",
      v.object({
        name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(LIMITS.name)),
        permissions: v.optional(v.array(v.picklist(PERMISSIONS)), []),
        expiry: v.optional(v.picklist(API_KEY_EXPIRIES), "never"),
        allowedIps: v.optional(allowedIpsInput, []),
      }),
    ),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
      const stale = await stepUpError(c);
      if (stale) return stale;
      const { name, permissions: requestedPermissions, expiry, allowedIps } = c.req.valid("json");
      const ipRules = parseIpRules(allowedIps);
      if (!ipRules.ok) return c.json({ error: ipRuleError(ipRules.invalid) }, 400);
      const permissions = [...new Set(requestedPermissions)];
      if (permissions.some((permission) => !user.permissions.includes(permission))) {
        return c.json(
          { error: "API keys can only use permissions assigned to your account." },
          403,
        );
      }
      const key = `uc_${randomToken(32)}`;
      const row = await insertApiKey.get(
        user.id,
        name,
        hashSecret(key),
        JSON.stringify(permissions),
        expiryFrom(expiry),
        JSON.stringify(ipRules.rules),
      );
      if (!row) throw new Error("API key insert did not return a row");
      await recordAudit(
        c,
        "api_key.created",
        `Created API key “${name}” (${API_KEY_EXPIRY_LABELS[expiry].toLowerCase()})`,
      );
      return c.json(
        {
          ...serializeApiKey(row, { name: user.name, avatarUrl: user.avatarUrl }, true),
          key,
        },
        201,
      );
    },
  )

  .patch(
    "/api-keys/:id",
    requireTeam,
    requireKeyAdmin,
    vValidator(
      "param",
      v.object({
        id: v.pipe(
          v.string(),
          v.transform(Number),
          v.integer(),
          v.minValue(1),
          v.maxValue(Number.MAX_SAFE_INTEGER),
        ),
      }),
    ),
    vValidator(
      "json",
      v.object({
        permissions: v.optional(v.array(v.picklist(PERMISSIONS))),
        expiry: v.optional(v.picklist(API_KEY_EXPIRIES)),
        allowedIps: v.optional(allowedIpsInput),
      }),
    ),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
      const stale = await stepUpError(c);
      if (stale) return stale;
      const { id } = c.req.valid("param");
      const body = c.req.valid("json");
      if (
        body.permissions === undefined &&
        body.expiry === undefined &&
        body.allowedIps === undefined
      ) {
        return c.json({ error: "Nothing to update." }, 400);
      }
      const ipRules = body.allowedIps === undefined ? null : parseIpRules(body.allowedIps);
      if (ipRules && !ipRules.ok) return c.json({ error: ipRuleError(ipRules.invalid) }, 400);
      const permissions = body.permissions ? [...new Set(body.permissions)] : null;
      if (permissions?.some((permission) => !user.permissions.includes(permission))) {
        return c.json(
          { error: "API keys can only use permissions assigned to your account." },
          403,
        );
      }
      const row = await updateApiKey.get(
        permissions ? JSON.stringify(permissions) : null,
        body.expiry === undefined ? 0 : 1,
        body.expiry === undefined ? null : expiryFrom(body.expiry),
        ipRules?.ok ? JSON.stringify(ipRules.rules) : null,
        id,
        user.id,
      );
      if (!row) return c.json({ error: "API key not found" }, 404);
      await recordAudit(c, "api_key.updated", `Updated API key “${row.name}”`);
      return c.json(serializeApiKey(row, { name: user.name, avatarUrl: user.avatarUrl }, true));
    },
  )

  .post(
    "/api-keys/:id/regenerate",
    requireTeam,
    requireKeyAdmin,
    vValidator(
      "param",
      v.object({
        id: v.pipe(
          v.string(),
          v.transform(Number),
          v.integer(),
          v.minValue(1),
          v.maxValue(Number.MAX_SAFE_INTEGER),
        ),
      }),
    ),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
      const stale = await stepUpError(c);
      if (stale) return stale;
      const key = `uc_${randomToken(32)}`;
      const row = await regenerateApiKey.get(hashSecret(key), c.req.valid("param").id, user.id);
      if (!row) return c.json({ error: KEY_NOT_REGENERATED }, 404);
      await recordAudit(c, "api_key.regenerated", `Regenerated API key “${row.name}”`);
      return c.json({
        ...serializeApiKey(row, { name: user.name, avatarUrl: user.avatarUrl }, true),
        key,
      });
    },
  )

  .delete(
    "/api-keys/:id",
    requireTeam,
    requireKeyAdmin,
    vValidator(
      "param",
      v.object({
        id: v.pipe(
          v.string(),
          v.transform(Number),
          v.integer(),
          v.minValue(1),
          v.maxValue(Number.MAX_SAFE_INTEGER),
        ),
      }),
    ),
    async (c) => {
      const user = c.get("user");
      if (!user) return c.json({ error: "Unauthorized" }, 401);
      if (user.suspended) return c.json({ error: "Your account has been suspended." }, 403);
      const { id } = c.req.valid("param");
      const owner = await hasOwnerRole(user.roles);
      const deleted = owner ? await deleteAnyApiKey.get(id) : await deleteApiKey.get(id, user.id);
      if (!deleted) {
        return c.json({ error: "API key not found" }, 404);
      }
      await recordAudit(c, "api_key.deleted", `Deleted API key #${id}`);
      return c.json({ ok: true as const });
    },
  )

  .patch(
    "/",
    requirePermission("manage_settings"),
    vValidator(
      "json",
      v.object({
        allowGuestFeedback: v.optional(v.boolean()),
        changelogEnabled: v.optional(v.boolean()),
        changelogComments: v.optional(v.boolean()),
        changelogReactions: v.optional(v.boolean()),
        assignmentMode: v.optional(v.picklist(ASSIGNMENT_MODES)),
        postboundEnabled: v.optional(v.boolean()),
        postboundFrom: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        postboundApiKey: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        smtpHost: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        smtpEnabled: v.optional(v.boolean()),
        smtpPort: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(65535))),
        smtpUser: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        smtpPass: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        smtpFrom: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        smtpSecure: v.optional(v.boolean()),
        discordEnabled: v.optional(v.boolean()),
        discordWebhookUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        teamsEnabled: v.optional(v.boolean()),
        teamsWebhookUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(2000))),
        oauthOnly: v.optional(v.boolean()),
        customerTags: v.optional(v.boolean()),
        customerTagsRequired: v.optional(v.boolean()),
        slackEnabled: v.optional(v.boolean()),
        slackWebhookUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(2000))),
        slackChangelog: v.optional(v.boolean()),
        slackSplit: v.optional(v.boolean()),
        slackChangelogWebhookUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(2000))),
        discordChangelog: v.optional(v.boolean()),
        discordSplit: v.optional(v.boolean()),
        discordChangelogWebhookUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        teamsChangelog: v.optional(v.boolean()),
        teamsSplit: v.optional(v.boolean()),
        teamsChangelogWebhookUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(2000))),
        notifyVoters: v.optional(v.boolean()),
        voteLimit: v.optional(
          v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(VOTE_LIMIT_MAX)),
        ),
        uploadLimitEnabled: v.optional(v.boolean()),
        uploadLimitImageMb: v.optional(
          v.pipe(v.number(), v.minValue(0), v.maxValue(UPLOAD_LIMIT_MB.max)),
        ),
        uploadLimitVideoMb: v.optional(
          v.pipe(v.number(), v.minValue(0), v.maxValue(UPLOAD_LIMIT_MB.max)),
        ),
        triageEnabled: v.optional(v.boolean()),
        triageBoards: v.optional(v.array(v.pipe(v.string(), v.maxLength(80)))),
        digestEnabled: v.optional(v.boolean()),
        digestDay: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(7))),
        digestHour: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(23))),
        inboundEnabled: v.optional(v.boolean()),
        inboundSecret: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        aiEnabled: v.optional(v.boolean()),
        aiBaseUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(300))),
        aiModel: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(100))),
        aiApiKey: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(300))),
        captchaPosts: v.optional(v.boolean()),
        captchaComments: v.optional(v.boolean()),
        captchaLogin: v.optional(v.boolean()),
        captchaSetup: v.optional(v.boolean()),
        captchaProvider: v.optional(v.picklist(["", ...CAPTCHA_PROVIDERS])),
        recaptchaSiteKey: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        recaptchaSecret: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(400))),
        hcaptchaSiteKey: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200))),
        hcaptchaSecret: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(400))),
        captchaClear: v.optional(v.picklist(CAPTCHA_KEYED_PROVIDERS)),
        analyticsEnabled: v.optional(v.boolean()),
        analyticsId: v.optional(v.pipe(v.string(), v.trim(), v.regex(MEASUREMENT_ID))),
        installPrompt: v.optional(v.boolean()),
        roadmapEnabled: v.optional(v.boolean()),
        taskOnPlanned: v.optional(v.boolean()),
        taskOnProgress: v.optional(v.boolean()),
      }),
    ),
    async (c) => {
      const body = c.req.valid("json");
      const current = await getWorkspace();
      const from =
        body.postboundFrom !== undefined ? body.postboundFrom.trim() : current.postbound_from;
      const hasKey = Boolean(
        body.postboundApiKey?.trim() || current.postbound_key_cipher || env.postboundApiKey,
      );
      const hasFrom = Boolean(from || env.postboundFrom);
      if (body.postboundEnabled && (!hasKey || !hasFrom)) {
        return c.json(
          {
            error: !hasKey
              ? "Add a Postbound API key first."
              : "Add a Postbound from address first.",
          },
          400,
        );
      }
      const smtpHost = body.smtpHost !== undefined ? body.smtpHost.trim() : current.smtp_host;
      const smtpFrom = body.smtpFrom !== undefined ? body.smtpFrom.trim() : current.smtp_from;
      if ((smtpHost && !smtpFrom) || (!smtpHost && smtpFrom)) {
        return c.json({ error: "Add both an SMTP host and from address." }, 400);
      }
      const hasSmtpHost = Boolean(smtpHost || env.smtpHost);
      const hasSmtpFrom = Boolean(smtpFrom || env.smtpFrom);
      if (body.smtpEnabled && (!hasSmtpHost || !hasSmtpFrom)) {
        return c.json({ error: "Add an SMTP host and from address first." }, 400);
      }
      const webhook = body.discordWebhookUrl?.trim();
      if (webhook && !isDiscordWebhook(webhook)) {
        return c.json({ error: "Enter a valid Discord webhook URL." }, 400);
      }
      if (body.discordEnabled && !webhook && !current.discord_webhook_cipher) {
        return c.json({ error: "Add a Discord webhook URL first." }, 400);
      }
      const teamsUrl = body.teamsWebhookUrl?.trim();
      if (teamsUrl && !isTeamsWebhook(teamsUrl)) {
        return c.json({ error: "Enter a valid Teams webhook URL." }, 400);
      }
      if (body.teamsEnabled && !teamsUrl && !current.teams_webhook_cipher) {
        return c.json({ error: "Add a Teams webhook URL first." }, 400);
      }
      const slackUrl = body.slackWebhookUrl?.trim();
      if (slackUrl && !isSlackWebhook(slackUrl)) {
        return c.json({ error: "Enter a valid Slack webhook URL." }, 400);
      }
      if (body.slackEnabled && !slackUrl && !current.slack_webhook_cipher) {
        return c.json({ error: "Add a Slack webhook URL first." }, 400);
      }
      const changelogHooks = [
        {
          label: "Discord",
          url: body.discordChangelogWebhookUrl,
          valid: isDiscordWebhook,
          needed: body.discordEnabled && body.discordSplit,
          saved: current.discord_changelog_cipher,
        },
        {
          label: "Teams",
          url: body.teamsChangelogWebhookUrl,
          valid: isTeamsWebhook,
          needed: body.teamsEnabled && body.teamsSplit,
          saved: current.teams_changelog_cipher,
        },
        {
          label: "Slack",
          url: body.slackChangelogWebhookUrl,
          valid: isSlackWebhook,
          needed: body.slackEnabled && body.slackSplit,
          saved: current.slack_changelog_cipher,
        },
      ];
      for (const hook of changelogHooks) {
        if (hook.url && !hook.valid(hook.url)) {
          return c.json({ error: `Enter a valid ${hook.label} webhook URL.` }, 400);
        }
        if (hook.needed && !hook.url && !hook.saved) {
          return c.json({ error: `Add a ${hook.label} changelog webhook URL first.` }, 400);
        }
      }
      if (body.digestEnabled && (!jobOrigin() || !(await emailEnabled()))) {
        return c.json(
          { error: "Turn on email and set PUBLIC_URL before sending the weekly digest." },
          400,
        );
      }
      if (body.inboundEnabled) {
        const postbound = await postboundStatus();
        if (!postbound.key) {
          return c.json(
            { error: "Add a Postbound API key in Settings, Notifications first." },
            400,
          );
        }
        if (!postbound.from) {
          return c.json(
            { error: "Add a Postbound from address in Settings, Notifications first." },
            400,
          );
        }
        const hasSecret = Boolean(body.inboundSecret?.trim() || current.inbound_secret_cipher);
        if (!hasSecret) {
          return c.json({ error: "Add the webhook signing secret first." }, 400);
        }
      }
      if (body.aiBaseUrl && !parseWebhookUrl(body.aiBaseUrl)) {
        return c.json({ error: "Enter a valid AI provider URL." }, 400);
      }
      if (body.aiEnabled) {
        const baseUrl = body.aiBaseUrl ?? current.ai_base_url;
        const model = body.aiModel ?? current.ai_model;
        if (!baseUrl || !model) {
          return c.json({ error: "Add an AI provider URL and model first." }, 400);
        }
      }
      if (body.customerTagsRequired) {
        const tags = await countTags.get();
        if (!tags?.n) return c.json({ error: "Add a tag before requiring one." }, 400);
      }
      if (
        [body.captchaPosts, body.captchaComments, body.captchaLogin, body.captchaSetup].some(
          Boolean,
        ) &&
        !activeProvider(current)
      ) {
        return c.json(
          {
            error:
              "Set the site and secret keys for the selected captcha provider before turning on captchas.",
          },
          400,
        );
      }
      const missingPair = [
        {
          label: "reCAPTCHA",
          site: body.recaptchaSiteKey ?? current.recaptcha_site_key,
          secret: body.recaptchaSecret || current.recaptcha_secret_cipher,
          touched: body.recaptchaSiteKey !== undefined || Boolean(body.recaptchaSecret),
        },
        {
          label: "hCaptcha",
          site: body.hcaptchaSiteKey ?? current.hcaptcha_site_key,
          secret: body.hcaptchaSecret || current.hcaptcha_secret_cipher,
          touched: body.hcaptchaSiteKey !== undefined || Boolean(body.hcaptchaSecret),
        },
      ].find((pair) => pair.touched && Boolean(pair.site) !== Boolean(pair.secret));
      if (missingPair) {
        return c.json({ error: `Add both the ${missingPair.label} site key and secret key.` }, 400);
      }
      if (body.analyticsEnabled && !(body.analyticsId || current.analytics_id)) {
        return c.json({ error: "Add a Google Analytics measurement ID first." }, 400);
      }
      if (body.oauthOnly) {
        const enabled = await countEnabledProviders.get();
        if (!enabled?.n) {
          return c.json(
            { error: "Turn on a sign-in method before requiring a connected account." },
            400,
          );
        }
      }
      await saveWorkspace(body);
      await recordAudit(c, "settings.updated", `Changed settings: ${Object.keys(body).join(", ")}`);
      const user = c.get("user");
      return c.json(
        await snapshot(
          publicOrigin(c),
          Boolean(user && hasPermission(user.permissions, "manage_staff")),
        ),
      );
    },
  )

  .patch(
    "/branding",
    requirePermission("manage_branding"),
    vValidator(
      "json",
      v.object({
        accent: v.optional(accentValue),
        logoUrl: v.optional(uploadUrl),
        logoDarkUrl: v.optional(uploadUrl),
        faviconUrl: v.optional(uploadUrl),
        shareImageUrl: v.optional(uploadUrl),
        siteName: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(SITE_LIMITS.name))),
        siteDescription: v.optional(
          v.pipe(v.string(), v.trim(), v.maxLength(SITE_LIMITS.description)),
        ),
      }),
    ),
    async (c) => {
      const branding = c.req.valid("json");
      await saveBranding(branding);
      await recordAudit(
        c,
        "branding.updated",
        `Changed branding: ${Object.keys(branding).join(", ")}`,
      );
      const user = c.get("user");
      return c.json(
        await snapshot(
          publicOrigin(c),
          Boolean(user && hasPermission(user.permissions, "manage_staff")),
        ),
      );
    },
  )

  .get("/users", requirePermission("manage_users"), async (c) => {
    const counts = hasPermission(c.get("user")?.permissions, "warn_users")
      ? await warningCounts()
      : null;
    return c.json({
      users: (await listUsers.all()).map((row) => ({
        ...serializeUser(row),
        warnings: counts ? (counts.get(row.id) ?? 0) : null,
      })),
      primaryOwnerId: await primaryOwnerId(),
    });
  })

  .patch(
    "/users/:id",
    requirePermission("manage_users"),
    vValidator("param", v.object({ id: v.string() })),
    vValidator(
      "json",
      v.object({
        suspended: v.optional(v.boolean()),
        roleIds: v.optional(
          v.pipe(v.array(v.pipe(v.number(), v.integer())), v.minLength(1), v.maxLength(50)),
        ),
      }),
    ),
    manageAccounts("manage_users"),
    async (c) => {
      const id = Number(c.req.valid("param").id);
      if (!Number.isInteger(id)) return c.json({ error: "Invalid user" }, 400);
      const person = await findPerson.get(id);
      if (!person) return c.json({ error: "User not found" }, 404);
      if (person.kind === "bot") return c.json({ error: BOT_ELSEWHERE }, 400);
      const actor = c.get("user");
      if (actor?.id === id)
        return c.json({ error: "You cannot change your own account here." }, 400);

      const body = c.req.valid("json");
      if (body.roleIds !== undefined) {
        const stale = await stepUpError(c);
        if (stale) return stale;
      }
      if (body.suspended !== undefined) {
        const stale = await optionalStepUpError(c, "suspend_user");
        if (stale) return stale;
      }
      let targetRoles: RoleRow[] | undefined;
      if (body.roleIds !== undefined) {
        if (!actor || !hasPermission(actor.permissions, "manage_roles")) {
          return c.json({ error: "Manage roles permission is required to change roles." }, 403);
        }
        const found = await Promise.all([...new Set(body.roleIds)].map((rid) => findRole.get(rid)));
        if (found.some((role) => !role)) return c.json({ error: "Role not found" }, 404);
        targetRoles = found.filter((role): role is RoleRow => Boolean(role));

        const current = new Set(await userRoleIds(id));
        const added = targetRoles.filter((role) => !current.has(role.id));

        for (const role of added) {
          const rolePermissions = parsePermissions(role.permissions);
          if (rolePermissions.some((permission) => !actor.permissions.includes(permission))) {
            return c.json(
              { error: "You can only assign roles with permissions available to your account." },
              403,
            );
          }
        }
        if ((await hasOwnerRole(added)) && !(await canManageOwners(actor))) {
          return c.json({ error: "Only an owner can assign or remove the Owner role." }, 403);
        }
      }
      const removingAccess =
        body.suspended === true ||
        (targetRoles !== undefined && !(await hasOwnerRole(targetRoles)));
      const denied = await protectOwner(c, person, removingAccess);
      if (denied) return denied;

      if (targetRoles && (await needsOwnerApproval(actor))) {
        const held = new Set(await userRoleIds(id));
        const grantsDashboard = targetRoles.some(
          (role) => !held.has(role.id) && parsePermissions(role.permissions).includes("dashboard"),
        );
        if (grantsDashboard) {
          return c.json(await queueRoleChange(c, person, targetRoles), 202);
        }
      }

      if (targetRoles) {
        const blocked = await assignRoles(person, targetRoles);
        if (blocked) return c.json(blocked, 403);
      }

      if (body.suspended !== undefined) {
        await setSuspended.run(body.suspended ? 1 : 0, id);
        if (body.suspended) await db.query("DELETE FROM sessions WHERE user_id = ?").run(id);
      }

      const changes = [
        body.suspended === undefined ? null : body.suspended ? "suspended" : "unsuspended",
        targetRoles ? `roles set to ${targetRoles.map((role) => role.name).join(", ")}` : null,
      ].filter(Boolean);
      await recordAudit(c, "user.updated", `Updated ${person.name}: ${changes.join(", ")}`);
      return c.json({ user: serializeUser((await findPerson.get(id)) ?? person) });
    },
  )

  .delete(
    "/users/:id",
    manageAccounts("manage_users"),
    vValidator("param", v.object({ id: v.string() })),
    async (c) => {
      const id = Number(c.req.valid("param").id);
      if (!Number.isInteger(id)) return c.json({ error: "Invalid user" }, 400);
      const person = await findPerson.get(id);
      if (!person) return c.json({ error: "User not found" }, 404);
      if (person.kind === "bot") return c.json({ error: BOT_ELSEWHERE }, 400);
      if (c.get("user")?.id === id) return c.json({ error: "You cannot delete yourself." }, 400);
      const denied = await protectOwner(c, person, true);
      if (denied) return denied;
      const stale = await optionalStepUpError(c, "delete_user");
      if (stale) return stale;
      await db.transaction(async () => {
        await unsubscribeUser(id);
        await deleteUser.run(id);
      });
      await recordAudit(c, "user.deleted", `Deleted user ${person.name}`);
      return c.json({ ok: true });
    },
  )

  .delete(
    "/users/:id/bio",
    manageAccounts("manage_users"),
    vValidator("param", v.object({ id: v.string() })),
    async (c) => {
      const id = Number(c.req.valid("param").id);
      if (!Number.isInteger(id)) return c.json({ error: "Invalid user" }, 400);
      const person = await findPerson.get(id);
      if (!person) return c.json({ error: "User not found" }, 404);
      if (person.kind === "bot") return c.json({ error: BOT_ELSEWHERE }, 400);
      const denied = await protectOwner(c, person, false);
      if (denied) return denied;
      await clearBio.run(id);
      await recordAudit(c, "user.bio_cleared", `Cleared the bio of ${person.name}`);
      return c.json({ user: serializeUser({ ...person, bio: "" }) });
    },
  )

  .get("/roles", requirePermission("manage_roles", "manage_users"), async (c) =>
    c.json(await rolesPayload()),
  )

  .post(
    "/roles",
    requirePermission("manage_roles"),
    vValidator(
      "json",
      v.object({
        name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(40)),
        permissions: v.optional(permissionList, []),
        iconUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500))),
      }),
    ),
    async (c) => {
      const { name, permissions, iconUrl } = c.req.valid("json");
      const user = c.get("user");
      if (!user || permissions.some((permission) => !user.permissions.includes(permission))) {
        return c.json({ error: "Roles can only grant permissions assigned to your account." }, 403);
      }
      if (await findRoleByName.get(name)) {
        return c.json({ error: "A role with that name already exists." }, 409);
      }
      const iconProblem = await roleIconError(iconUrl ?? "");
      if (iconProblem) return c.json({ error: iconProblem }, 400);
      const stale = await optionalStepUpError(c, "edit_roles");
      if (stale) return stale;
      const row = await insertRole.get(name, encodePermissions(permissions), iconUrl ?? "");
      if (!row) return c.json({ error: "Could not create the role." }, 500);
      await recordAudit(c, "role.created", `Created role “${name}”`);
      return c.json(await rolesPayload(), 201);
    },
  )

  .patch(
    "/roles/order",
    requirePermission("manage_roles"),
    vValidator(
      "json",
      v.object({
        ids: v.pipe(
          v.array(v.pipe(v.number(), v.integer(), v.minValue(1))),
          v.minLength(1),
          v.maxLength(100),
        ),
      }),
    ),
    async (c) => {
      const { ids } = c.req.valid("json");
      const roles = await listRoles.all();
      const known = new Set(roles.map((role) => role.id));
      const complete =
        ids.length === roles.length &&
        new Set(ids).size === ids.length &&
        ids.every((id) => known.has(id));
      if (!complete) return c.json({ error: "Send every role in the new order." }, 400);
      await db.transaction(async () => {
        for (const [position, id] of ids.entries()) {
          await setRolePosition.run(position, id);
        }
      });
      return c.json(await rolesPayload());
    },
  )

  .patch(
    "/roles/:id",
    requirePermission("manage_roles"),
    vValidator("param", v.object({ id: v.string() })),
    vValidator(
      "json",
      v.object({
        name: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(40))),
        permissions: v.optional(permissionList),
        iconUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500))),
      }),
    ),
    async (c) => {
      const id = Number(c.req.valid("param").id);
      if (!Number.isInteger(id)) return c.json({ error: "Invalid role" }, 400);
      const role = await findRole.get(id);
      if (!role) return c.json({ error: "Role not found" }, 404);

      const body = c.req.valid("json");
      if (role.locked === 1 && body.permissions !== undefined) {
        return c.json({ error: "This role's permissions are locked." }, 400);
      }
      const user = c.get("user");
      if (beyondActor(user, parsePermissions(role.permissions))) {
        return c.json({ error: "You can only edit roles whose permissions you also have." }, 403);
      }
      if (body.permissions?.some((permission) => !user?.permissions.includes(permission))) {
        return c.json({ error: "Roles can only grant permissions assigned to your account." }, 403);
      }
      if (
        body.permissions?.includes("dashboard") &&
        !parsePermissions(role.permissions).includes("dashboard") &&
        (await needsOwnerApproval(user))
      ) {
        return c.json(
          { error: "Only an owner can add dashboard access to a role while owner approval is on." },
          403,
        );
      }

      const name = body.name?.trim() || role.name;
      if (name.toLowerCase() !== role.name.toLowerCase() && (await findRoleByName.get(name))) {
        return c.json({ error: "A role with that name already exists." }, 409);
      }
      const permissions = body.permissions ?? parsePermissions(role.permissions);
      const iconUrl = body.iconUrl !== undefined ? body.iconUrl : role.icon_url;
      if (iconUrl !== role.icon_url) {
        const iconProblem = await roleIconError(iconUrl);
        if (iconProblem) return c.json({ error: iconProblem }, 400);
      }
      const stale = await optionalStepUpError(c, "edit_roles");
      if (stale) return stale;
      const grantsStaff =
        permissions.includes("dashboard") &&
        !parsePermissions(role.permissions).includes("dashboard");
      const adding = grantsStaff ? await countRolePeopleOnly(id) : 0;
      const outcome = await withinPlanLimit("staffSeats", adding, () =>
        updateRole.run(name, encodePermissions(permissions), iconUrl, id),
      );
      if ("blocked" in outcome) return c.json(outcome.blocked, 403);
      await recordAudit(c, "role.updated", `Updated role “${name}”`);
      return c.json(await rolesPayload());
    },
  )

  .delete(
    "/roles/:id",
    requirePermission("manage_roles"),
    vValidator("param", v.object({ id: v.string() })),
    async (c) => {
      const id = Number(c.req.valid("param").id);
      if (!Number.isInteger(id)) return c.json({ error: "Invalid role" }, 400);
      const role = await findRole.get(id);
      if (!role) return c.json({ error: "Role not found" }, 404);
      if (role.locked === 1) return c.json({ error: "This role cannot be deleted." }, 400);
      if (beyondActor(c.get("user"), parsePermissions(role.permissions))) {
        return c.json({ error: "You can only delete roles whose permissions you also have." }, 403);
      }
      if ((await countRoleUsers(id)) > 0) {
        return c.json({ error: "Reassign users before deleting this role." }, 400);
      }
      const stale = await optionalStepUpError(c, "edit_roles");
      if (stale) return stale;
      await deleteRole.run(id);
      await recordAudit(c, "role.deleted", `Deleted role “${role.name}”`);
      return c.json(await rolesPayload());
    },
  )

  .post(
    "/invites",
    requirePermission("manage_staff"),
    vValidator(
      "json",
      v.object({
        email: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.email()),
      }),
    ),
    async (c) => {
      const { email } = c.req.valid("json");
      const staffRole = await findRole.get(await staffRoleId());
      if (beyondActor(c.get("user"), parsePermissions(staffRole?.permissions ?? null))) {
        return c.json(
          { error: "You can only invite staff if you have every permission the Staff role has." },
          403,
        );
      }
      const existing = await findUserByEmail.get(email);
      if (existing) {
        const person = await findPerson.get(existing.id);
        if (person && isStaffRow(person)) {
          return c.json({ error: "That email already has a staff account." }, 409);
        }
      }
      const stale = await optionalStepUpError(c, "invite_staff");
      if (stale) return stale;
      if (await needsOwnerApproval(c.get("user"))) {
        return c.json(await queueInvite(c, email), 202);
      }
      return inviteStaff(c, email);
    },
  )

  .delete(
    "/invites/:id",
    requirePermission("manage_staff"),
    vValidator("param", v.object({ id: v.string() })),
    async (c) => {
      const id = Number(c.req.valid("param").id);
      if (!Number.isInteger(id)) return c.json({ error: "Invalid invite" }, 400);
      await deleteInvite.run(id);
      return c.json(await snapshot(publicOrigin(c), true));
    },
  )

  .delete(
    "/staff/:id",
    manageAccounts("manage_staff"),
    vValidator("param", v.object({ id: v.string() })),
    async (c) => {
      const id = Number(c.req.valid("param").id);
      if (!Number.isInteger(id)) return c.json({ error: "Invalid staff member" }, 400);
      if (c.get("user")?.id === id) return c.json({ error: "You cannot remove yourself." }, 400);
      const person = await findPerson.get(id);
      if (!person || person.kind === "bot") return c.json({ error: "Staff member not found" }, 404);
      const denied = await protectOwner(c, person, true);
      if (denied) return denied;
      if ((await countWithPermission("dashboard")) <= 1) {
        return c.json({ error: "The workspace needs at least one staff member." }, 400);
      }
      const stale = await stepUpError(c);
      if (stale) return stale;
      await setUserRoles(id, [await memberRoleId()]);
      await recordAudit(c, "staff.removed", `Removed ${person.name} from staff`);
      return c.json(await snapshot(publicOrigin(c), true));
    },
  );
