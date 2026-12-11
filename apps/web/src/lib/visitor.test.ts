import { afterEach, expect, test } from "bun:test";
import { visitorHeaders } from "./visitor";

const randomUUID = Object.getOwnPropertyDescriptor(crypto, "randomUUID");
const store = new Map<string, string>();

function embedOnPlainHttp() {
  Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
  Object.defineProperty(globalThis, "window", {
    value: { location: { pathname: "/embed/feedback" } },
    configurable: true,
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
    configurable: true,
  });
}

afterEach(() => {
  if (randomUUID) Object.defineProperty(crypto, "randomUUID", randomUUID);
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "localStorage");
  store.clear();
});

test("an embed on plain HTTP, where randomUUID is missing, still gets a visitor id", () => {
  embedOnPlainHttp();
  const id = visitorHeaders()["x-visitor-id"];
  expect(id).toMatch(/^[0-9a-f]{32}$/);
  expect(visitorHeaders()["x-visitor-id"]).toBe(id);
});
