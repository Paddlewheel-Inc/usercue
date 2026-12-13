import { can } from "./queries";

export const SETTINGS_PAGES = [
  { id: "general", href: "/admin/settings", label: "General", group: "workspace" },
  { id: "workflow", href: "/admin/settings/workflow", label: "Workflow", group: "workspace" },
  { id: "branding", href: "/admin/settings/branding", label: "Branding", group: "workspace" },
  { id: "icons", href: "/admin/settings/icons", label: "Icons", group: "workspace" },
  { id: "links", href: "/admin/settings/links", label: "Links", group: "workspace" },
  {
    id: "maintenance",
    href: "/admin/settings/maintenance",
    label: "Maintenance",
    group: "workspace",
  },
  { id: "tags", href: "/admin/settings/tags", label: "Tags", group: "boards" },
  {
    id: "auto-replies",
    href: "/admin/settings/auto-replies",
    label: "Auto-replies",
    group: "boards",
  },
  { id: "rules", href: "/admin/settings/rules", label: "Rules", group: "boards" },
  {
    id: "board-access",
    href: "/admin/settings/board-access",
    label: "Board access",
    group: "boards",
  },
  { id: "post-forms", href: "/admin/settings/post-forms", label: "Post forms", group: "boards" },
  { id: "community", href: "/admin/settings/community", label: "Community", group: "boards" },
  {
    id: "notifications",
    href: "/admin/settings/notifications",
    label: "Notifications",
    group: "connections",
  },
  {
    id: "integrations",
    href: "/admin/settings/integrations",
    label: "Integrations",
    group: "connections",
  },
  {
    id: "project-management",
    href: "/admin/settings/project-management",
    label: "Project management",
    group: "connections",
  },
  { id: "analytics", href: "/admin/settings/analytics", label: "Analytics", group: "connections" },
  { id: "api-keys", href: "/admin/settings/api-keys", label: "API keys", group: "connections" },
  { id: "team", href: "/admin/settings/team", label: "Team", group: "people" },
  { id: "users", href: "/admin/settings/users", label: "Users", group: "people" },
  { id: "roles", href: "/admin/settings/roles", label: "Roles", group: "people" },
  { id: "bots", href: "/admin/settings/bots", label: "Bots", group: "people" },
  { id: "staff-page", href: "/admin/settings/staff-page", label: "Staff page", group: "people" },
  { id: "auth", href: "/admin/settings/auth", label: "Authentication", group: "security" },
  { id: "captchas", href: "/admin/settings/captchas", label: "Captchas", group: "security" },
  { id: "security", href: "/admin/settings/security", label: "Security", group: "security" },
  { id: "audit", href: "/admin/settings/audit", label: "Audit log", group: "data" },
  { id: "backups", href: "/admin/settings/backups", label: "Backups", group: "data" },
  { id: "updates", href: "/admin/settings/updates", label: "Updates", group: "data" },
  { id: "health", href: "/admin/settings/health", label: "Health", group: "data" },
  { id: "danger", href: "/admin/settings/danger", label: "Danger zone", group: "data" },
] as const;

export type SettingsPageId = (typeof SETTINGS_PAGES)[number]["id"];

type Viewer = Parameters<typeof can>[0];

const MANAGE_SETTINGS_PAGES: readonly SettingsPageId[] = [
  "general",
  "workflow",
  "notifications",
  "integrations",
  "project-management",
  "health",
  "audit",
  "backups",
  "updates",
  "auth",
  "captchas",
  "rules",
  "auto-replies",
  "analytics",
  "links",
];

export function canOpenSettingsPage(me: Viewer, id: SettingsPageId): boolean {
  if (id === "team") return can(me, "manage_staff");
  if (id === "staff-page") return can(me, "manage_staff_page");
  if (id === "branding") return can(me, "manage_branding");
  if (id === "maintenance") return can(me, "manage_maintenance");
  if (id === "icons") {
    return can(me, "manage_settings") || can(me, "manage_boards") || can(me, "manage_roles");
  }
  if (id === "tags") return can(me, "manage_posts") || can(me, "manage_settings");
  if (id === "community") return can(me, "manage_settings") || can(me, "manage_boards");
  if (MANAGE_SETTINGS_PAGES.includes(id)) return can(me, "manage_settings");
  if (id === "danger" || id === "post-forms" || id === "board-access") {
    return can(me, "manage_boards");
  }
  if (id === "users") return can(me, "manage_users");
  if (id === "bots") return can(me, "manage_bots");
  if (id === "api-keys" || id === "security") return can(me, "dashboard");
  return can(me, "manage_roles");
}

const BY_LABEL = new Map<string, (typeof SETTINGS_PAGES)[number]>(
  SETTINGS_PAGES.map((page) => [page.label, page]),
);

const MENTION = new RegExp(
  `Settings, (${[...BY_LABEL.keys()]
    .sort((a, b) => b.length - a.length)
    .map((label) => label.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&"))
    .join("|")})(?![\\w-])`,
  "g",
);

export type SettingsTextPart = string | { href: string };

export function settingsTextParts(
  text: string,
  canOpen: (id: SettingsPageId) => boolean,
): SettingsTextPart[] {
  const parts: SettingsTextPart[] = [];
  let start = 0;
  for (const match of text.matchAll(MENTION)) {
    const page = BY_LABEL.get(match[1] ?? "");
    if (!page || !canOpen(page.id)) continue;
    const end = match.index + match[0].length;
    parts.push(`${text.slice(start, end)} `, { href: page.href });
    start = end;
  }
  parts.push(text.slice(start));
  return parts.filter((part) => part !== "");
}
