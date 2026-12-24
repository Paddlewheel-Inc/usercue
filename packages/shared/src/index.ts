export const STATUSES = ["open", "planned", "in_progress", "complete", "closed"] as const;
export type BuiltinStatus = (typeof STATUSES)[number];
export type Status = string;
export * from "./automod";
export * from "./changelog";
export * from "./community";
export * from "./confirmations";
export * from "./discordEmbeds";
export * from "./emailTemplates";
export * from "./entitlements";
export * from "./fields";
export * from "./icons";
export * from "./importing";
export * from "./issueTrackers";
export * from "./linkify";
export * from "./markdown";
export * from "./priority";
export * from "./projectManagement";
export * from "./seasons";
export * from "./similar";
export * from "./tasks";
export * from "./template";
export * from "./updates";
export * from "./views";
export * from "./visibility";
export * from "./webhooks";
export * from "./workflow";

export const STATUS_LABELS: Record<Status, string> = {
  open: "Open",
  planned: "Planned",
  in_progress: "In Progress",
  complete: "Complete",
  closed: "Closed",
};

export const SORTS = ["top", "new", "discussed", "trending", "priority"] as const;
export type Sort = (typeof SORTS)[number];
export const STAFF_SORTS: readonly Sort[] = ["priority"];
export const TRENDING_DAYS = 14;

export const VOTE_LIMIT_MAX = 100;
export const VOTE_LIMIT_CODE = "vote_limit";

export const CAPTCHA_PROVIDERS = ["recaptcha", "hcaptcha", "altcha"] as const;
export type CaptchaProvider = (typeof CAPTCHA_PROVIDERS)[number];

export const CAPTCHA_KEYED_PROVIDERS = ["recaptcha", "hcaptcha"] as const;
export type CaptchaKeyedProvider = (typeof CAPTCHA_KEYED_PROVIDERS)[number];

export const CAPTCHA_PROVIDER_LABELS: Record<CaptchaProvider, string> = {
  recaptcha: "reCAPTCHA",
  hcaptcha: "hCaptcha",
  altcha: "ALTCHA",
};

export const CAPTCHA_ACTIONS = ["posts", "comments", "login", "setup"] as const;
export type CaptchaAction = (typeof CAPTCHA_ACTIONS)[number];

export function captchaAsksSignedIn(action: CaptchaAction): boolean {
  return action === "login" || action === "setup";
}

export const CAPTCHA_ACTION_LABELS: Record<CaptchaAction, string> = {
  posts: "New suggestions",
  comments: "Comments and replies",
  login: "Sign in and workspace login",
  setup: "Workspace setup and invitations",
};

export const ASSIGNMENT_MODES = ["off", "manual", "auto"] as const;
export type AssignmentMode = (typeof ASSIGNMENT_MODES)[number];

export const ASSIGNMENT_LABELS: Record<AssignmentMode, string> = {
  off: "Off",
  manual: "Manual",
  auto: "Automatic",
};

export const ACCENT_IDS = [
  "pink",
  "rose",
  "coral",
  "amber",
  "green",
  "teal",
  "blue",
  "violet",
] as const;
export type AccentId = (typeof ACCENT_IDS)[number];

export const ACCENTS: { id: AccentId; label: string; hex: string }[] = [
  { id: "pink", label: "Pink", hex: "#ff2b87" },
  { id: "rose", label: "Rose", hex: "#e11d48" },
  { id: "coral", label: "Coral", hex: "#f15a36" },
  { id: "amber", label: "Amber", hex: "#e08a12" },
  { id: "green", label: "Green", hex: "#1f9d55" },
  { id: "teal", label: "Teal", hex: "#0f9d90" },
  { id: "blue", label: "Blue", hex: "#3b6ef5" },
  { id: "violet", label: "Violet", hex: "#7c4dff" },
];

export const TAG_COLOR_IDS = [
  "pink",
  "rose",
  "coral",
  "amber",
  "lime",
  "green",
  "teal",
  "sky",
  "blue",
  "violet",
  "stone",
] as const;
export type TagColor = (typeof TAG_COLOR_IDS)[number];

export const TAG_COLORS: { id: TagColor; hex: string }[] = [
  { id: "pink", hex: "#ff2b87" },
  { id: "rose", hex: "#e11d48" },
  { id: "coral", hex: "#f15a36" },
  { id: "amber", hex: "#e08a12" },
  { id: "lime", hex: "#7da317" },
  { id: "green", hex: "#1f9d55" },
  { id: "teal", hex: "#0f9d90" },
  { id: "sky", hex: "#2f8fbf" },
  { id: "blue", hex: "#3b6ef5" },
  { id: "violet", hex: "#7c4dff" },
  { id: "stone", hex: "#8a8178" },
];

export function tagColorHex(color: string): string {
  return TAG_COLORS.find((item) => item.id === color)?.hex ?? "#8a8178";
}

export const CHANGELOG_REACTION_IDS = ["up", "party", "heart", "rocket"] as const;
export type ChangelogReaction = (typeof CHANGELOG_REACTION_IDS)[number];

export const CHANGELOG_REACTIONS: { id: ChangelogReaction; label: string; emoji: string }[] = [
  { id: "up", label: "Like", emoji: "👍" },
  { id: "party", label: "Celebrate", emoji: "🎉" },
  { id: "heart", label: "Love", emoji: "❤️" },
  { id: "rocket", label: "Ship", emoji: "🚀" },
];

export const CHANGELOG_LIMITS = {
  sectionLabel: 40,
  contributors: 20,
  suggestions: 10,
} as const;

export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export const RULE_LIMITS = { title: 80, body: 600, count: 30 } as const;

export const STAFF_PAGE_LIMITS = { title: 80, groupName: 60, groups: 20 } as const;

export const LIVE_PATH = "/api/live";
export const LIVE_AREAS = [
  "posts",
  "changelog",
  "tags",
  "boards",
  "workflow",
  "tasks",
  "staff-page",
  "reports",
] as const;
export type LiveArea = (typeof LIVE_AREAS)[number];

export const API_KEY_EXPIRIES = ["never", "7d", "30d", "90d", "1y"] as const;
export type ApiKeyExpiry = (typeof API_KEY_EXPIRIES)[number];

export const API_KEY_EXPIRY_LABELS: Record<ApiKeyExpiry, string> = {
  never: "Never expires",
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  "1y": "1 year",
};

export const API_KEY_EXPIRY_SECONDS: Record<Exclude<ApiKeyExpiry, "never">, number> = {
  "7d": 7 * 86_400,
  "30d": 30 * 86_400,
  "90d": 90 * 86_400,
  "1y": 365 * 86_400,
};

export const LIMITS = {
  title: 140,
  body: 8000,
  comment: 2000,
  name: 60,
  imageBytes: 1_500_000,
  videoBytes: 32_000_000,
  mentions: 8,
  roleMentions: 3,
} as const;

export {
  IMAGE_WIDTH,
  isEmptyHtml,
  isInternalHref,
  mentionChip,
  parseMentionIds,
  parseRoleMentionIds,
  roleMentionChip,
  sanitizeHtml,
  stripHtml,
} from "./html";

export const PERMISSIONS = [
  "dashboard",
  "manage_posts",
  "change_post_status",
  "delete_posts",
  "manage_boards",
  "manage_tasks",
  "manage_settings",
  "manage_branding",
  "manage_users",
  "manage_roles",
  "manage_staff",
  "manage_staff_page",
  "manage_bots",
  "manage_maintenance",
  "warn_users",
  "view_development",
  "view_previews",
  "view_tasks",
  "view_team_notes",
  "skip_cooldowns",
  "skip_automod",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_GROUPS = ["General", "Posts", "Workspace", "People"] as const;
export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

export const PERMISSION_META: Record<
  Permission,
  { label: string; description: string; group: PermissionGroup }
> = {
  dashboard: {
    label: "Dashboard",
    description: "Open the staff workspace and triage inbox.",
    group: "General",
  },
  manage_posts: {
    label: "Edit posts",
    description: "Edit, tag, move, and merge posts, and write the changelog.",
    group: "Posts",
  },
  change_post_status: {
    label: "Change post status",
    description: "Update the status and assignee of posts.",
    group: "Posts",
  },
  delete_posts: {
    label: "Delete posts",
    description: "Delete posts and comments.",
    group: "Posts",
  },
  manage_boards: {
    label: "Manage boards",
    description: "Create and rename feedback boards.",
    group: "Posts",
  },
  manage_tasks: {
    label: "Manage tasks",
    description: "Delete tasks and task comments that other people wrote.",
    group: "General",
  },
  manage_settings: {
    label: "Workspace settings",
    description: "Change general and authentication settings.",
    group: "Workspace",
  },
  manage_branding: {
    label: "Branding",
    description: "Change the workspace name, description, icons, logo, and colour.",
    group: "Workspace",
  },
  manage_users: {
    label: "Manage users",
    description: "View, suspend, and delete registered accounts.",
    group: "People",
  },
  manage_roles: {
    label: "Manage roles",
    description: "Create roles and choose their permissions.",
    group: "People",
  },
  manage_staff: {
    label: "Manage staff",
    description: "Invite people to the workspace and remove staff.",
    group: "People",
  },
  manage_staff_page: {
    label: "Staff page",
    description: "Edit the public staff page. Also needs Dashboard.",
    group: "Workspace",
  },
  manage_bots: {
    label: "Manage bots",
    description:
      "Create bots, choose their roles, and make API keys for them. Bots can only get permissions you have.",
    group: "People",
  },
  manage_maintenance: {
    label: "Maintenance mode",
    description:
      "Turn maintenance mode on and off, and keep using the site while it is on. Also needs Dashboard to open Settings.",
    group: "Workspace",
  },
  warn_users: {
    label: "Warn people",
    description:
      "Send people a warning, see their past warnings, and remove warnings. Only works on accounts whose permissions you also have.",
    group: "People",
  },
  view_development: {
    label: "View development",
    description: "See staff-only GitHub links on posts. Also needs Dashboard.",
    group: "Posts",
  },
  view_previews: {
    label: "View previews",
    description: "See every preview on posts. Also needs Dashboard.",
    group: "Posts",
  },
  view_tasks: {
    label: "View tasks on posts",
    description: "See the tasks linked to a post. Also needs Dashboard.",
    group: "Posts",
  },
  view_team_notes: {
    label: "View team notes",
    description: "Read and add internal notes, and use AI assist. Also needs Dashboard.",
    group: "Posts",
  },
  skip_cooldowns: {
    label: "Skip cooldowns",
    description: "Post suggestions and comments without waiting for the cooldown.",
    group: "Posts",
  },
  skip_automod: {
    label: "Skip automod",
    description: "Post suggestions and comments without automod checking them.",
    group: "Posts",
  },
};

export const UPLOAD_LIMIT_MB = { max: 100, image: 1.5, video: 32 } as const;

export const MAX_REQUEST_BYTES = (UPLOAD_LIMIT_MB.max + 1) * 1_000_000;

export const SITE_DEFAULTS = {
  name: "UserCue",
  description:
    "Collect feedback, prioritise with your team, and keep customers in the loop from one place.",
  faviconUrl: "/usercue.svg",
  shareImageUrl: "/og.png",
} as const;

export const SITE_LIMITS = { name: 60, description: 200 } as const;

export type TitlePart = string | null | undefined | false;

export function pageTitle(parts: readonly TitlePart[], site: string, unread = 0): string {
  const name = site.trim() || SITE_DEFAULTS.name;
  const named = parts
    .map((part) => (part ? part.replace(/\s+/g, " ").trim() : ""))
    .filter((part, index, all) => part && part !== name && all.indexOf(part) === index);
  const title = [...named, name].join(" · ");
  return unread > 0 ? `(${unread > 99 ? "99+" : unread}) ${title}` : title;
}

export const ERROR_PAGE_DEFAULTS = {
  notFoundTitle: "Page not found",
  notFoundMessage:
    "This page doesn’t exist or has moved. Check the address, or head back to the board.",
  errorTitle: "Couldn’t load this page",
} as const;

export const ERROR_PAGE_LIMITS = { title: 80, message: 500 } as const;

export const CUSTOM_CSS_LIMIT = 20_000;

export const TEAM_BOARD_LIMITS = { body: 2000, pinned: 5, shown: 50 } as const;

export const MAINTENANCE_LIMITS = { reason: 500 } as const;

export const MAINTENANCE_DEFAULT_REASON =
  "This site is down for maintenance. Please check back soon.";

export const USER_KINDS = ["person", "bot"] as const;
export type UserKind = (typeof USER_KINDS)[number];
export type AuthorKind = UserKind | "guest";

export const BOT_LIMITS = { name: 60, keys: 20 } as const;

export const MESSAGE_LIMITS = { subject: 120, body: 2000, reason: 500 } as const;

export const WARNING_LIMITS = { reason: 1000 } as const;

export const AUTH_PROVIDERS = ["github", "discord", "google", "roblox", "azure"] as const;
export type AuthProviderId = (typeof AUTH_PROVIDERS)[number];

export const AUTH_PROVIDER_META: Record<
  AuthProviderId,
  { label: string; console: string; redirectField: string; hint?: string }
> = {
  github: {
    label: "GitHub",
    console: "https://github.com/settings/developers",
    redirectField: "Authorization callback URL",
  },
  discord: {
    label: "Discord",
    console: "https://discord.com/developers/applications",
    redirectField: "Redirects",
  },
  google: {
    label: "Google",
    console: "https://console.cloud.google.com/apis/credentials",
    redirectField: "Authorized redirect URIs",
  },
  roblox: {
    label: "Roblox",
    console: "https://create.roblox.com/dashboard/credentials",
    redirectField: "Redirect URLs",
    hint: "Roblox does not share an email. A new account is created from the Roblox user id.",
  },
  azure: {
    label: "Azure",
    console: "https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade",
    redirectField: "Redirect URI",
    hint: "Use a multitenant app registration. Personal and work Microsoft accounts both sign in through the common endpoint.",
  },
};
