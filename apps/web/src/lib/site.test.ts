import { afterEach, expect, test } from "bun:test";
import { applyFavicon, saveSiteName } from "./site";

const html = await Bun.file(new URL("../../index.html", import.meta.url)).text();

function page(saved: Record<string, string>, hasIcon = true, title = "UserCue") {
  const attributes = new Map([
    ["href", "/usercue.svg"],
    ["type", "image/svg+xml"],
  ]);
  const icon = {
    getAttribute: (name: string) => attributes.get(name) ?? null,
    removeAttribute: (name: string) => attributes.delete(name),
    set href(value: string) {
      attributes.set("href", value);
    },
  };
  const document = {
    title,
    documentElement: { dataset: {}, style: { setProperty() {} } },
    querySelector: (selector: string) =>
      selector === 'link[rel="icon"]' ? (hasIcon ? icon : null) : { content: "" },
  };
  const localStorage = {
    getItem: (key: string) => saved[key] ?? null,
    setItem: (key: string, value: string) => {
      saved[key] = value;
    },
    removeItem: (key: string) => {
      delete saved[key];
    },
  };
  return { document, localStorage, attributes };
}

function boot({ document, localStorage }: ReturnType<typeof page>) {
  const beforeApp = html.slice(html.indexOf("<title>"));
  const scripts = [...beforeApp.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  for (const [, code = ""] of scripts) {
    new Function("document", "localStorage", code)(document, localStorage);
  }
}

const original = { document: globalThis.document, localStorage: globalThis.localStorage };
afterEach(() => {
  Object.assign(globalThis, original);
});

test("a saved favicon shows before the app loads", () => {
  const saved: Record<string, string> = {};
  const first = page(saved);
  Object.assign(globalThis, first);
  applyFavicon("/api/uploads/brand.png");
  expect(first.attributes.get("href")).toBe("/api/uploads/brand.png");

  const next = page(saved);
  boot(next);
  expect(next.attributes.get("href")).toBe("/api/uploads/brand.png");
  expect(next.attributes.has("type")).toBe(false);
});

test("going back to the default favicon replaces the saved one", () => {
  const saved: Record<string, string> = {};
  Object.assign(globalThis, page(saved));
  applyFavicon("/api/uploads/brand.png");
  Object.assign(globalThis, page(saved));
  applyFavicon("/usercue.svg");

  const next = page(saved);
  boot(next);
  expect(next.attributes.get("href")).toBe("/usercue.svg");
});

test("pages without a saved favicon or an icon link still start", () => {
  const fresh = page({});
  boot(fresh);
  expect(fresh.attributes.get("href")).toBe("/usercue.svg");
  expect(() => boot(page({ "usercue-favicon": "/api/uploads/brand.png" }, false))).not.toThrow();
});

test("a saved site name shows in the tab before the app loads", () => {
  const saved: Record<string, string> = {};
  Object.assign(globalThis, page(saved));
  saveSiteName("Acme Feedback");

  const next = page(saved);
  boot(next);
  expect(next.document.title).toBe("Acme Feedback");
});

test("the server's own title is not replaced", () => {
  const next = page({ "usercue-site-name": "Acme Feedback" }, true, "");
  boot(next);
  expect(next.document.title).toBe("");
});

test("a tab without a saved site name keeps the default title", () => {
  const next = page({});
  boot(next);
  expect(next.document.title).toBe("UserCue");
});
