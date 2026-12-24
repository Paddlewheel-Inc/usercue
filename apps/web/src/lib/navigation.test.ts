import { expect, test } from "bun:test";
import { serverNavigations } from "./navigation";

const leavesToServer = (path: string) => serverNavigations.some((pattern) => pattern.test(path));

test("the service worker leaves files and server pages alone", () => {
  for (const path of [
    "/link-preview-template.svg",
    "/api/settings/post-card/template.svg",
    "/post/12.json",
    "/sso?token=abc",
  ]) {
    expect(leavesToServer(path), path).toBe(true);
  }
});

test("the service worker opens app pages from the cache", () => {
  for (const path of ["/", "/roadmap", "/post/12", "/admin/settings/branding"]) {
    expect(leavesToServer(path), path).toBe(false);
  }
});
