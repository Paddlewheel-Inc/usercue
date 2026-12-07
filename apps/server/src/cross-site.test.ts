import { expect, test } from "bun:test";
import { crossSiteWrite } from "./middleware";

const host = "feedback.example.com";

test("allows reads and same-origin writes", () => {
  expect(crossSiteWrite("GET", { site: "cross-site" }, host)).toBe(false);
  expect(crossSiteWrite("POST", { site: "same-origin" }, host)).toBe(false);
  expect(crossSiteWrite("POST", { origin: "https://feedback.example.com" }, host)).toBe(false);
});

test("blocks cross-site and same-site writes", () => {
  expect(crossSiteWrite("POST", { site: "cross-site" }, host)).toBe(true);
  expect(crossSiteWrite("PATCH", { site: "same-site" }, host)).toBe(true);
  expect(crossSiteWrite("DELETE", { origin: "https://evil.example" }, host)).toBe(true);
  expect(
    crossSiteWrite("POST", { origin: "https://feedback.example.com.evil.example" }, host),
  ).toBe(true);
  expect(crossSiteWrite("POST", { origin: "null" }, host)).toBe(true);
});

test("leaves bearer-token and non-browser requests alone", () => {
  expect(crossSiteWrite("POST", { site: "cross-site", authorization: "Bearer uc_x" }, host)).toBe(
    false,
  );
  expect(crossSiteWrite("POST", {}, host)).toBe(false);
});
