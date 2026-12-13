import { describe, expect, test } from "bun:test";
import type { Permission } from "@usercue/shared";
import { canOpenSettingsPage, SETTINGS_PAGES, settingsTextParts } from "./settingsPages";

const viewer = (permissions: Permission[]) => ({ user: { permissions } });
const everything = () => true;

describe("settingsTextParts", () => {
  test("adds a here link after a settings page the viewer can open", () => {
    expect(settingsTextParts("Add a tag under Settings, Tags first.", everything)).toEqual([
      "Add a tag under Settings, Tags ",
      { href: "/admin/settings/tags" },
      " first.",
    ]);
    expect(settingsTextParts("Turn that on in Settings, Tags.", everything)).toEqual([
      "Turn that on in Settings, Tags ",
      { href: "/admin/settings/tags" },
      ".",
    ]);
  });

  test("leaves the text alone when the viewer can't open the page", () => {
    expect(settingsTextParts("Add a tag under Settings, Tags first.", () => false)).toEqual([
      "Add a tag under Settings, Tags first.",
    ]);
    expect(
      settingsTextParts(
        "Connect Linear or Jira in Settings, Integrations first.",
        (id) => id === "tags",
      ),
    ).toEqual(["Connect Linear or Jira in Settings, Integrations first."]);
  });

  test("matches whole page names, including names of more than one word", () => {
    expect(
      settingsTextParts(
        "Using the API key from Settings, Project management. Add a key.",
        everything,
      ),
    ).toEqual([
      "Using the API key from Settings, Project management ",
      { href: "/admin/settings/project-management" },
      ". Add a key.",
    ]);
    expect(settingsTextParts("See Settings, Audit log.", everything)).toEqual([
      "See Settings, Audit log ",
      { href: "/admin/settings/audit" },
      ".",
    ]);
    expect(settingsTextParts("Open Settings, Staff page now.", everything)).toEqual([
      "Open Settings, Staff page ",
      { href: "/admin/settings/staff-page" },
      " now.",
    ]);
    expect(settingsTextParts("Open Settings, Tagsy.", everything)).toEqual([
      "Open Settings, Tagsy.",
    ]);
  });

  test("ignores settings pages in other products", () => {
    const linear =
      "Create a personal API key in Linear under Settings, Account, Security & access.";
    expect(settingsTextParts(linear, everything)).toEqual([linear]);
  });

  test("links every mention in the text", () => {
    expect(settingsTextParts("Use Settings, Users or Settings, Roles.", everything)).toEqual([
      "Use Settings, Users ",
      { href: "/admin/settings/users" },
      " or Settings, Roles ",
      { href: "/admin/settings/roles" },
      ".",
    ]);
  });
});

describe("canOpenSettingsPage", () => {
  test("guests and members can't open any settings page", () => {
    for (const page of SETTINGS_PAGES) {
      expect(canOpenSettingsPage(undefined, page.id)).toBe(false);
      expect(canOpenSettingsPage(viewer([]), page.id)).toBe(false);
    }
  });

  test("follows the permission each page needs", () => {
    const triage = viewer(["dashboard", "manage_posts"]);
    expect(canOpenSettingsPage(triage, "tags")).toBe(true);
    expect(canOpenSettingsPage(triage, "integrations")).toBe(false);
    expect(canOpenSettingsPage(triage, "project-management")).toBe(false);
    expect(canOpenSettingsPage(triage, "security")).toBe(true);
    const admin = viewer(["dashboard", "manage_settings"]);
    expect(canOpenSettingsPage(admin, "integrations")).toBe(true);
    expect(canOpenSettingsPage(admin, "project-management")).toBe(true);
    expect(canOpenSettingsPage(admin, "users")).toBe(false);
    expect(canOpenSettingsPage(admin, "branding")).toBe(false);
    expect(canOpenSettingsPage(viewer(["manage_users"]), "users")).toBe(true);
    expect(canOpenSettingsPage(admin, "bots")).toBe(false);
    expect(canOpenSettingsPage(viewer(["manage_users"]), "bots")).toBe(false);
    expect(canOpenSettingsPage(viewer(["dashboard", "manage_bots"]), "bots")).toBe(true);
    expect(canOpenSettingsPage(viewer(["manage_roles"]), "roles")).toBe(true);
  });
});
