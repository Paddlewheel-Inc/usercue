import { WORKFLOW_ICONS, type WorkflowIcon } from "./workflow";

export type CustomIconUrl = `/api/uploads/${string}`;
export type IconChoice = WorkflowIcon | CustomIconUrl;

export const CUSTOM_ICON_URL = /^\/api\/uploads\/[A-Za-z0-9_-]+\.(?:png|jpg|gif)$/;

export const CUSTOM_ICON_LIMITS = { count: 100, bytes: 256_000, name: 40 } as const;

export function isCustomIconUrl(value: unknown): value is CustomIconUrl {
  return typeof value === "string" && CUSTOM_ICON_URL.test(value);
}

export function isBuiltinIcon(value: unknown): value is WorkflowIcon {
  return typeof value === "string" && (WORKFLOW_ICONS as readonly string[]).includes(value);
}

export const LINK_PLACEMENTS = ["public", "staff"] as const;
export type LinkPlacement = (typeof LINK_PLACEMENTS)[number];

export const LINK_LIMITS = { count: 20, label: 40, url: 500 } as const;

export function linkUrlError(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Enter a full web address starting with https://";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "Links must start with http:// or https://";
  }
  if (url.username || url.password) return "Links cannot include a username or password.";
  return null;
}
