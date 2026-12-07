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
