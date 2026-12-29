import type { AssignmentMode } from "@usercue/shared";
import {
  ACCENT_IDS,
  ASSIGNMENT_MODES,
  isHexColor,
  LIMITS,
  SITE_DEFAULTS,
  UPLOAD_LIMIT_MB,
} from "@usercue/shared";
import { db } from "./db";
import { forgetPublishedUpdates } from "./embed";
import { encryptSecret, hashSecret } from "./secret";
import { userStaffSql } from "./visibility";

export interface WorkspaceRow {
  id: number;
  allow_guest_feedback: number;
  postbound_enabled: number;
  postbound_from: string;
  postbound_key_cipher: string;
  postbound_key_hash: string;
  smtp_enabled: number;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_pass_cipher: string;
  smtp_from: string;
  smtp_secure: number;
  assignment_mode: string;
  assignment_cursor: number;
  accent: string;
  logo_url: string;
  logo_dark_url: string;
  changelog_enabled: number;
  changelog_comments: number;
  changelog_reactions: number;
  discord_enabled: number;
  discord_webhook_cipher: string;
  discord_webhook_hash: string;
  teams_enabled: number;
  teams_webhook_cipher: string;
  teams_webhook_hash: string;
  oauth_only: number;
  customer_tags: number;
  customer_tags_required: number;
  site_name: string;
  site_description: string;
  favicon_url: string;
  share_image_url: string;
  slack_enabled: number;
  slack_webhook_cipher: string;
  slack_webhook_hash: string;
  notify_voters: number;
  vote_limit: number;
  triage_enabled: number;
  digest_enabled: number;
  digest_day: number;
  digest_hour: number;
  digest_last_sent_at: number;
  inbound_enabled: number;
  inbound_secret_cipher: string;
  inbound_secret_hash: string;
  ai_enabled: number;
  ai_base_url: string;
  ai_model: string;
  ai_key_cipher: string;
  ai_key_hash: string;
  captcha_posts: number;
  captcha_comments: number;
  captcha_login: number;
  captcha_setup: number;
  analytics_enabled: number;
  analytics_id: string;
  captcha_provider: string;
  recaptcha_site_key: string;
  recaptcha_secret_cipher: string;
  recaptcha_secret_hash: string;
  hcaptcha_site_key: string;
  hcaptcha_secret_cipher: string;
  hcaptcha_secret_hash: string;
  staff_page_enabled: number;
  upload_limit_enabled: number;
  upload_limit_image_mb: number;
  upload_limit_video_mb: number;
  discord_changelog: number;
  discord_split: number;
  discord_changelog_cipher: string;
  discord_changelog_hash: string;
  teams_changelog: number;
  teams_split: number;
  teams_changelog_cipher: string;
  teams_changelog_hash: string;
  slack_changelog: number;
  slack_split: number;
  slack_changelog_cipher: string;
  slack_changelog_hash: string;
  hide_branding: number;
  custom_css: string;
  seasonal_theme: string;
  seasonal_hats: number;
  seasonal_effects: number;
  not_found_page: number;
  not_found_title: string;
  not_found_message: string;
  error_title: string;
  error_message: string;
  recap_enabled: number;
  onboarding_pending: number;
  visitor_guide: number;
  online_indicators: number;
  install_prompt: number;
  roadmap_enabled: number;
  task_on_planned: number;
  task_on_progress: number;
}

export interface WorkspaceExtras {
  slackEnabled?: boolean;
  slackWebhookUrl?: string;
  slackChangelog?: boolean;
  slackSplit?: boolean;
  slackChangelogWebhookUrl?: string;
  discordChangelog?: boolean;
  discordSplit?: boolean;
  discordChangelogWebhookUrl?: string;
  teamsChangelog?: boolean;
  teamsSplit?: boolean;
  teamsChangelogWebhookUrl?: string;
  notifyVoters?: boolean;
  voteLimit?: number;
  triageEnabled?: boolean;
  triageBoards?: string[];
  digestEnabled?: boolean;
  digestDay?: number;
  digestHour?: number;
  inboundEnabled?: boolean;
  inboundSecret?: string;
  aiEnabled?: boolean;
  aiBaseUrl?: string;
  aiModel?: string;
  aiApiKey?: string;
  captchaPosts?: boolean;
  captchaComments?: boolean;
  captchaLogin?: boolean;
  captchaSetup?: boolean;
  analyticsEnabled?: boolean;
  analyticsId?: string;
  installPrompt?: boolean;
  roadmapEnabled?: boolean;
  taskOnPlanned?: boolean;
  taskOnProgress?: boolean;
  captchaProvider?: string;
  recaptchaSiteKey?: string;
  recaptchaSecret?: string;
  hcaptchaSiteKey?: string;
  hcaptchaSecret?: string;
  captchaClear?: "recaptcha" | "hcaptcha";
  uploadLimitEnabled?: boolean;
  uploadLimitImageMb?: number;
  uploadLimitVideoMb?: number;
}

export interface Branding {
  name: string;
  description: string;
  faviconUrl: string;
  shareImageUrl: string;
}

export interface StaffAssignee {
  id: number;
  name: string;
  avatarUrl: string | null;
}

const select = db.query<WorkspaceRow>("SELECT * FROM workspace WHERE id = 1");
const update = db.query(
  `UPDATE workspace SET
     allow_guest_feedback = ?,
     postbound_enabled = ?,
     postbound_from = ?,
     postbound_key_cipher = ?,
     postbound_key_hash = ?,
     smtp_enabled = ?,
     smtp_host = ?,
     smtp_port = ?,
     smtp_user = ?,
     smtp_pass_cipher = ?,
     smtp_from = ?,
     smtp_secure = ?,
     assignment_mode = ?,
     changelog_enabled = ?,
     changelog_comments = ?,
     changelog_reactions = ?,
     discord_enabled = ?,
     discord_webhook_cipher = ?,
     discord_webhook_hash = ?,
     teams_enabled = ?,
     teams_webhook_cipher = ?,
     teams_webhook_hash = ?,
     oauth_only = ?,
     customer_tags = ?,
     customer_tags_required = ?
   WHERE id = 1`,
);
const updateBranding = db.query(
  `UPDATE workspace SET
     accent = ?,
     logo_url = ?,
     logo_dark_url = ?,
     site_name = ?,
     site_description = ?,
     favicon_url = ?,
     share_image_url = ?
   WHERE id = 1`,
);
const setCursor = db.query("UPDATE workspace SET assignment_cursor = ? WHERE id = 1");
const listStaff = db.query<{ id: number; name: string; avatar_url: string | null }>(
  `SELECT u.id, u.name, u.avatar_url
   FROM users u
   WHERE u.suspended = 0 AND u.kind = 'person' AND ${userStaffSql("u.id")}
   ORDER BY u.id`,
);

const empty: WorkspaceRow = {
  id: 1,
  allow_guest_feedback: 1,
  postbound_enabled: 0,
  postbound_from: "",
  postbound_key_cipher: "",
  postbound_key_hash: "",
  smtp_enabled: 0,
  smtp_host: "",
  smtp_port: 587,
  smtp_user: "",
  smtp_pass_cipher: "",
  smtp_from: "",
  smtp_secure: 0,
  assignment_mode: "off",
  assignment_cursor: 0,
  accent: "pink",
  logo_url: "",
  logo_dark_url: "",
  changelog_enabled: 0,
  changelog_comments: 0,
  changelog_reactions: 0,
  discord_enabled: 0,
  discord_webhook_cipher: "",
  discord_webhook_hash: "",
  teams_enabled: 0,
  teams_webhook_cipher: "",
  teams_webhook_hash: "",
  oauth_only: 0,
  customer_tags: 0,
  customer_tags_required: 0,
  site_name: "",
  site_description: "",
  favicon_url: "",
  share_image_url: "",
  slack_enabled: 0,
  slack_webhook_cipher: "",
  slack_webhook_hash: "",
  notify_voters: 1,
  vote_limit: 0,
  triage_enabled: 1,
  digest_enabled: 0,
  digest_day: 1,
  digest_hour: 9,
  digest_last_sent_at: 0,
  inbound_enabled: 0,
  inbound_secret_cipher: "",
  inbound_secret_hash: "",
  ai_enabled: 0,
  ai_base_url: "",
  ai_model: "",
  ai_key_cipher: "",
  ai_key_hash: "",
  captcha_posts: 0,
  captcha_comments: 0,
  captcha_login: 0,
  captcha_setup: 0,
  analytics_enabled: 0,
  analytics_id: "",
  captcha_provider: "",
  recaptcha_site_key: "",
  recaptcha_secret_cipher: "",
  recaptcha_secret_hash: "",
  hcaptcha_site_key: "",
  hcaptcha_secret_cipher: "",
  hcaptcha_secret_hash: "",
  staff_page_enabled: 0,
  upload_limit_enabled: 0,
  upload_limit_image_mb: UPLOAD_LIMIT_MB.image,
  upload_limit_video_mb: UPLOAD_LIMIT_MB.video,
  discord_changelog: 0,
  discord_split: 0,
  discord_changelog_cipher: "",
  discord_changelog_hash: "",
  teams_changelog: 0,
  teams_split: 0,
  teams_changelog_cipher: "",
  teams_changelog_hash: "",
  slack_changelog: 0,
  slack_split: 0,
  slack_changelog_cipher: "",
  slack_changelog_hash: "",
  hide_branding: 0,
  custom_css: "",
  seasonal_theme: "off",
  seasonal_hats: 1,
  seasonal_effects: 1,
  not_found_page: 0,
  not_found_title: "",
  not_found_message: "",
  error_title: "",
  error_message: "",
  recap_enabled: 1,
  onboarding_pending: 0,
  visitor_guide: 0,
  online_indicators: 1,
  install_prompt: 1,
  roadmap_enabled: 1,
  task_on_planned: 0,
  task_on_progress: 0,
};

function urlOrigin(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return value;
  }
}

export function parseAssignmentMode(value: string | null | undefined): AssignmentMode {
  return ASSIGNMENT_MODES.find((mode) => mode === value) ?? "off";
}

export function parseAccent(value: string | null | undefined): string {
  const preset = ACCENT_IDS.find((item) => item === value);
  if (preset) return preset;
  if (typeof value === "string" && isHexColor(value)) return value.toLowerCase();
  return "pink";
}

export async function getWorkspace(): Promise<WorkspaceRow> {
  const row = await select.get();
  if (row) return row;
  await db.query("INSERT INTO workspace (id) VALUES (1) ON CONFLICT (id) DO NOTHING").run();
  return (await select.get()) ?? empty;
}

async function updateColumns(columns: Record<string, string | number>) {
  const names = Object.keys(columns);
  if (names.length === 0) return;
  const assignments = names.map((name) => `${name} = $${name}`).join(", ");
  await db.query(`UPDATE workspace SET ${assignments} WHERE id = 1`).run(columns);
}

async function saveExtras(patch: WorkspaceExtras, current: WorkspaceRow) {
  const columns: Record<string, string | number> = {};
  const flag = (value: boolean) => (value ? 1 : 0);
  const secret = (value: string | undefined, cipher: string, hash: string) => {
    const clean = value?.trim();
    if (!clean) return;
    columns[cipher] = encryptSecret(clean);
    columns[hash] = hashSecret(clean);
  };

  if (patch.slackEnabled !== undefined) columns.slack_enabled = flag(patch.slackEnabled);
  secret(patch.slackWebhookUrl, "slack_webhook_cipher", "slack_webhook_hash");
  if (patch.slackChangelog !== undefined) columns.slack_changelog = flag(patch.slackChangelog);
  if (patch.slackSplit !== undefined) columns.slack_split = flag(patch.slackSplit);
  secret(patch.slackChangelogWebhookUrl, "slack_changelog_cipher", "slack_changelog_hash");
  if (patch.discordChangelog !== undefined) {
    columns.discord_changelog = flag(patch.discordChangelog);
  }
  if (patch.discordSplit !== undefined) columns.discord_split = flag(patch.discordSplit);
  secret(patch.discordChangelogWebhookUrl, "discord_changelog_cipher", "discord_changelog_hash");
  if (patch.teamsChangelog !== undefined) columns.teams_changelog = flag(patch.teamsChangelog);
  if (patch.teamsSplit !== undefined) columns.teams_split = flag(patch.teamsSplit);
  secret(patch.teamsChangelogWebhookUrl, "teams_changelog_cipher", "teams_changelog_hash");
  if (patch.notifyVoters !== undefined) columns.notify_voters = flag(patch.notifyVoters);
  if (patch.voteLimit !== undefined) columns.vote_limit = patch.voteLimit;
  if (patch.uploadLimitEnabled !== undefined) {
    columns.upload_limit_enabled = flag(patch.uploadLimitEnabled);
  }
  if (patch.uploadLimitImageMb !== undefined) {
    columns.upload_limit_image_mb = patch.uploadLimitImageMb;
  }
  if (patch.uploadLimitVideoMb !== undefined) {
    columns.upload_limit_video_mb = patch.uploadLimitVideoMb;
  }
  if (patch.triageEnabled !== undefined) columns.triage_enabled = flag(patch.triageEnabled);
  if (patch.triageBoards !== undefined) await setTriageBoards(patch.triageBoards);
  if (patch.digestEnabled !== undefined) {
    columns.digest_enabled = flag(patch.digestEnabled);
    if (patch.digestEnabled && current.digest_enabled === 0) {
      columns.digest_last_sent_at = Math.floor(Date.now() / 1000);
    }
  }
  if (patch.digestDay !== undefined) columns.digest_day = patch.digestDay;
  if (patch.digestHour !== undefined) columns.digest_hour = patch.digestHour;
  if (patch.inboundEnabled !== undefined) columns.inbound_enabled = flag(patch.inboundEnabled);
  secret(patch.inboundSecret, "inbound_secret_cipher", "inbound_secret_hash");
  if (patch.aiEnabled !== undefined) columns.ai_enabled = flag(patch.aiEnabled);
  if (patch.aiBaseUrl !== undefined) {
    const baseUrl = patch.aiBaseUrl.trim().replace(/\/+$/, "");
    columns.ai_base_url = baseUrl;
    if (urlOrigin(baseUrl) !== urlOrigin(current.ai_base_url) && !patch.aiApiKey?.trim()) {
      columns.ai_key_cipher = "";
      columns.ai_key_hash = "";
    }
  }
  if (patch.aiModel !== undefined) columns.ai_model = patch.aiModel.trim();
  secret(patch.aiApiKey, "ai_key_cipher", "ai_key_hash");
  if (patch.captchaPosts !== undefined) columns.captcha_posts = flag(patch.captchaPosts);
  if (patch.captchaComments !== undefined) columns.captcha_comments = flag(patch.captchaComments);
  if (patch.captchaLogin !== undefined) columns.captcha_login = flag(patch.captchaLogin);
  if (patch.captchaSetup !== undefined) columns.captcha_setup = flag(patch.captchaSetup);
  if (patch.captchaProvider !== undefined) columns.captcha_provider = patch.captchaProvider;
  if (patch.recaptchaSiteKey !== undefined) {
    columns.recaptcha_site_key = patch.recaptchaSiteKey.trim();
  }
  secret(patch.recaptchaSecret, "recaptcha_secret_cipher", "recaptcha_secret_hash");
  if (patch.hcaptchaSiteKey !== undefined) columns.hcaptcha_site_key = patch.hcaptchaSiteKey.trim();
  secret(patch.hcaptchaSecret, "hcaptcha_secret_cipher", "hcaptcha_secret_hash");
  if (patch.captchaClear) {
    columns[`${patch.captchaClear}_site_key`] = "";
    columns[`${patch.captchaClear}_secret_cipher`] = "";
    columns[`${patch.captchaClear}_secret_hash`] = "";
  }
  if (patch.analyticsEnabled !== undefined)
    columns.analytics_enabled = flag(patch.analyticsEnabled);
  if (patch.analyticsId !== undefined)
    columns.analytics_id = patch.analyticsId.trim().toUpperCase();
  if (patch.installPrompt !== undefined) columns.install_prompt = flag(patch.installPrompt);
  if (patch.roadmapEnabled !== undefined) columns.roadmap_enabled = flag(patch.roadmapEnabled);
  if (patch.taskOnPlanned !== undefined) columns.task_on_planned = flag(patch.taskOnPlanned);
  if (patch.taskOnProgress !== undefined) columns.task_on_progress = flag(patch.taskOnProgress);

  await updateColumns(columns);
}

export interface WorkspacePatch extends WorkspaceExtras {
  allowGuestFeedback?: boolean;
  postboundEnabled?: boolean;
  postboundFrom?: string;
  postboundApiKey?: string;
  smtpEnabled?: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  smtpFrom?: string;
  smtpSecure?: boolean;
  assignmentMode?: AssignmentMode;
  changelogEnabled?: boolean;
  changelogComments?: boolean;
  changelogReactions?: boolean;
  discordEnabled?: boolean;
  discordWebhookUrl?: string;
  teamsEnabled?: boolean;
  teamsWebhookUrl?: string;
  oauthOnly?: boolean;
  customerTags?: boolean;
  customerTagsRequired?: boolean;
}

export async function saveWorkspace(patch: WorkspacePatch) {
  const current = await getWorkspace();
  const allow =
    patch.allowGuestFeedback === undefined
      ? current.allow_guest_feedback
      : patch.allowGuestFeedback
        ? 1
        : 0;
  const postbound =
    patch.postboundEnabled === undefined
      ? current.postbound_enabled
      : patch.postboundEnabled
        ? 1
        : 0;
  const from =
    patch.postboundFrom !== undefined ? patch.postboundFrom.trim() : current.postbound_from;
  const cipher = patch.postboundApiKey?.trim()
    ? encryptSecret(patch.postboundApiKey.trim())
    : current.postbound_key_cipher;
  const hash = patch.postboundApiKey?.trim()
    ? hashSecret(patch.postboundApiKey.trim())
    : current.postbound_key_hash;
  const smtpEnabled =
    patch.smtpEnabled === undefined ? current.smtp_enabled : patch.smtpEnabled ? 1 : 0;
  const smtpHost = patch.smtpHost !== undefined ? patch.smtpHost.trim() : current.smtp_host;
  const smtpPort = patch.smtpPort ?? current.smtp_port;
  const smtpUser = patch.smtpUser !== undefined ? patch.smtpUser.trim() : current.smtp_user;
  const smtpMoved = smtpHost !== current.smtp_host || smtpUser !== current.smtp_user;
  const smtpPassCipher = patch.smtpPass?.trim()
    ? encryptSecret(patch.smtpPass.trim())
    : smtpMoved
      ? ""
      : current.smtp_pass_cipher;
  const smtpFrom = patch.smtpFrom !== undefined ? patch.smtpFrom.trim() : current.smtp_from;
  const smtpSecure =
    patch.smtpSecure === undefined ? current.smtp_secure : patch.smtpSecure ? 1 : 0;
  const mode =
    patch.assignmentMode === undefined
      ? parseAssignmentMode(current.assignment_mode)
      : patch.assignmentMode;
  const flag = (value: boolean | undefined, current: number) =>
    value === undefined ? current : value ? 1 : 0;
  const changelog = flag(patch.changelogEnabled, current.changelog_enabled);
  const changelogComments = flag(patch.changelogComments, current.changelog_comments);
  const changelogReactions = flag(patch.changelogReactions, current.changelog_reactions);
  const discord =
    patch.discordEnabled === undefined ? current.discord_enabled : patch.discordEnabled ? 1 : 0;
  const webhookCipher = patch.discordWebhookUrl?.trim()
    ? encryptSecret(patch.discordWebhookUrl.trim())
    : current.discord_webhook_cipher;
  const webhookHash = patch.discordWebhookUrl?.trim()
    ? hashSecret(patch.discordWebhookUrl.trim())
    : current.discord_webhook_hash;
  const teams =
    patch.teamsEnabled === undefined ? current.teams_enabled : patch.teamsEnabled ? 1 : 0;
  const teamsCipher = patch.teamsWebhookUrl?.trim()
    ? encryptSecret(patch.teamsWebhookUrl.trim())
    : current.teams_webhook_cipher;
  const teamsHash = patch.teamsWebhookUrl?.trim()
    ? hashSecret(patch.teamsWebhookUrl.trim())
    : current.teams_webhook_hash;
  const oauth = flag(patch.oauthOnly, current.oauth_only);
  let customerTags = flag(patch.customerTags, current.customer_tags);
  let customerTagsRequired = flag(patch.customerTagsRequired, current.customer_tags_required);
  if (customerTagsRequired) customerTags = 1;
  if (!customerTags) customerTagsRequired = 0;
  await update.run(
    allow,
    postbound,
    from,
    cipher,
    hash,
    smtpEnabled,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPassCipher,
    smtpFrom,
    smtpSecure,
    mode,
    changelog,
    changelogComments,
    changelogReactions,
    discord,
    webhookCipher,
    webhookHash,
    teams,
    teamsCipher,
    teamsHash,
    oauth,
    customerTags,
    customerTagsRequired,
  );
  await saveExtras(patch, current);
  forgetPublishedUpdates();
  return getWorkspace();
}

export async function saveBranding(patch: {
  accent?: string;
  logoUrl?: string;
  logoDarkUrl?: string;
  siteName?: string;
  siteDescription?: string;
  faviconUrl?: string;
  shareImageUrl?: string;
}) {
  const current = await getWorkspace();
  const text = (value: string | undefined, fallback: string) =>
    value === undefined ? fallback : value.trim();
  await updateBranding.run(
    patch.accent === undefined ? parseAccent(current.accent) : parseAccent(patch.accent),
    text(patch.logoUrl, current.logo_url),
    text(patch.logoDarkUrl, current.logo_dark_url),
    text(patch.siteName, current.site_name),
    text(patch.siteDescription, current.site_description),
    text(patch.faviconUrl, current.favicon_url),
    text(patch.shareImageUrl, current.share_image_url),
  );
  return getWorkspace();
}

export async function workspaceBranding(workspace?: WorkspaceRow): Promise<Branding> {
  const row = workspace ?? (await getWorkspace());
  return {
    name: row.site_name.trim() || SITE_DEFAULTS.name,
    description: row.site_description.trim() || SITE_DEFAULTS.description,
    faviconUrl: row.favicon_url.trim() || SITE_DEFAULTS.faviconUrl,
    shareImageUrl: row.share_image_url.trim() || SITE_DEFAULTS.shareImageUrl,
  };
}

export async function oauthOnly() {
  return (await getWorkspace()).oauth_only === 1;
}

export async function customerTagMode(workspace?: WorkspaceRow) {
  const row = workspace ?? (await getWorkspace());
  const allowed = row.customer_tags === 1;
  return { allowed, required: allowed && row.customer_tags_required === 1 };
}

export interface ChangelogFlags {
  enabled: boolean;
  comments: boolean;
  reactions: boolean;
}

export async function changelogFlags(workspace?: WorkspaceRow): Promise<ChangelogFlags> {
  const row = workspace ?? (await getWorkspace());
  return {
    enabled: row.changelog_enabled === 1,
    comments: row.changelog_comments === 1,
    reactions: row.changelog_reactions === 1,
  };
}

export async function staffPageEnabled(workspace?: WorkspaceRow): Promise<boolean> {
  return (workspace ?? (await getWorkspace())).staff_page_enabled === 1;
}

export async function setStaffPageEnabled(enabled: boolean) {
  await getWorkspace();
  await updateColumns({ staff_page_enabled: enabled ? 1 : 0 });
}

export async function analyticsMeasurementId(workspace?: WorkspaceRow): Promise<string | null> {
  const row = workspace ?? (await getWorkspace());
  return row.analytics_enabled === 1 && row.analytics_id ? row.analytics_id : null;
}

export async function guestsAllowed(workspace?: WorkspaceRow): Promise<boolean> {
  return (workspace ?? (await getWorkspace())).allow_guest_feedback === 1;
}

export async function assignmentMode(workspace?: WorkspaceRow): Promise<AssignmentMode> {
  return parseAssignmentMode((workspace ?? (await getWorkspace())).assignment_mode);
}

export async function workspaceAccent(workspace?: WorkspaceRow): Promise<string> {
  return parseAccent((workspace ?? (await getWorkspace())).accent);
}

export async function workspaceLogos(
  workspace?: WorkspaceRow,
): Promise<{ light: string | null; dark: string | null }> {
  const row = workspace ?? (await getWorkspace());
  return {
    light: row.logo_url.trim() || null,
    dark: row.logo_dark_url.trim() || null,
  };
}

export async function listAssignableStaff(): Promise<StaffAssignee[]> {
  return (await listStaff.all()).map((row) => ({
    id: row.id,
    name: row.name,
    avatarUrl: row.avatar_url || null,
  }));
}

export async function pickNextAssignee(): Promise<StaffAssignee | null> {
  const staff = await listAssignableStaff();
  const first = staff[0];
  if (!first) return null;
  const cursor = (await getWorkspace()).assignment_cursor;
  const next = staff.find((person) => person.id > cursor) ?? first;
  await setCursor.run(next.id);
  return next;
}

const megabytes = (value: number) =>
  Math.round((value === 0 ? UPLOAD_LIMIT_MB.max : value) * 1_000_000);

export async function uploadLimits(workspace?: WorkspaceRow) {
  const row = workspace ?? (await getWorkspace());
  if (row.upload_limit_enabled !== 1) {
    return { imageBytes: LIMITS.imageBytes, videoBytes: LIMITS.videoBytes };
  }
  return {
    imageBytes: megabytes(row.upload_limit_image_mb),
    videoBytes: megabytes(row.upload_limit_video_mb),
  };
}

export async function roadmapEnabled(workspace?: WorkspaceRow): Promise<boolean> {
  return (workspace ?? (await getWorkspace())).roadmap_enabled === 1;
}

export async function voteLimit(): Promise<number> {
  return (await getWorkspace()).vote_limit;
}

export async function notifyVotersEnabled(): Promise<boolean> {
  return (await getWorkspace()).notify_voters === 1;
}

const listTriageBoards = db.query<{ slug: string }>(
  "SELECT slug FROM boards WHERE triage = 1 ORDER BY position, id",
);
const listAllBoards = db.query<{ slug: string; name: string; triage: number }>(
  "SELECT slug, name, triage FROM boards ORDER BY position, id",
);
const postTriage = db.query<{ triage: number }>(
  "SELECT b.triage FROM posts p JOIN boards b ON b.id = p.board_id WHERE p.id = ?",
);
const clearTriageBoards = db.query("UPDATE boards SET triage = 0");
const enableTriageBoard = db.query("UPDATE boards SET triage = 1 WHERE slug = ?");

async function setTriageBoards(slugs: string[]) {
  await db.transaction(async () => {
    await clearTriageBoards.run();
    for (const slug of slugs) await enableTriageBoard.run(slug);
  });
}

export async function triageBoardSlugs(workspace?: WorkspaceRow): Promise<string[]> {
  if ((workspace ?? (await getWorkspace())).triage_enabled !== 1) return [];
  return (await listTriageBoards.all()).map((row) => row.slug);
}

export async function triageBoardChoices() {
  return (await listAllBoards.all()).map((row) => ({
    slug: row.slug,
    name: row.name,
    enabled: row.triage === 1,
  }));
}

export async function triageEnabledFor(postId: number): Promise<boolean> {
  if ((await getWorkspace()).triage_enabled !== 1) return false;
  return (await postTriage.get(postId))?.triage === 1;
}
