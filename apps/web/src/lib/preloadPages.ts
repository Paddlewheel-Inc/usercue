export type PreloadPage =
  | "auth"
  | "forgot-password"
  | "account"
  | "messages"
  | "profile"
  | "recap"
  | "staff"
  | "changelog"
  | "dashboard"
  | "admin"
  | "settings"
  | "tasks"
  | "reports"
  | "welcome";

export function pagesToPreload(viewer: {
  signedIn: boolean;
  staff: boolean;
  changelog: boolean;
  onboarding: boolean;
}): PreloadPage[] {
  const pages: PreloadPage[] = viewer.signedIn
    ? ["account", "messages", "profile", "recap", "staff"]
    : ["auth", "forgot-password", "messages", "profile", "staff"];
  if (viewer.changelog) pages.push("changelog");
  if (viewer.staff) pages.push("dashboard", "admin", "settings", "tasks", "reports");
  if (viewer.staff && viewer.onboarding) pages.push("welcome");
  return pages;
}
