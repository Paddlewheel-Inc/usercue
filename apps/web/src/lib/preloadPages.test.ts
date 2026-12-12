import { expect, test } from "bun:test";
import { pagesToPreload } from "./preloadPages";

const viewer = { signedIn: false, staff: false, changelog: false, onboarding: false };

test("guests preload the sign-in pages but not pages that need an account", () => {
  expect(pagesToPreload(viewer)).toEqual([
    "auth",
    "forgot-password",
    "messages",
    "profile",
    "staff",
  ]);
  expect(pagesToPreload({ ...viewer, changelog: true })).toContain("changelog");
});

test("signed-in people skip the sign-in pages", () => {
  expect(pagesToPreload({ ...viewer, signedIn: true })).toEqual([
    "account",
    "messages",
    "profile",
    "recap",
    "staff",
  ]);
});

test("staff also preload the admin pages, and the welcome page only while setting up", () => {
  const staff = pagesToPreload({ ...viewer, signedIn: true, staff: true, changelog: true });
  expect(staff).toEqual([
    "account",
    "messages",
    "profile",
    "recap",
    "staff",
    "changelog",
    "dashboard",
    "admin",
    "settings",
    "tasks",
    "reports",
  ]);
  expect(pagesToPreload({ ...viewer, signedIn: true, staff: true, onboarding: true })).toContain(
    "welcome",
  );
});
