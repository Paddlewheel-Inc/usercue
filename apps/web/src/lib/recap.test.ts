import { afterEach, expect, test } from "bun:test";
import { dismissShownRecap, markRecapNotice, recapNotice } from "./recap";

const store = new Map<string, string>();

function withStorage() {
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    },
    configurable: true,
  });
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, "localStorage");
  store.clear();
});

test("the recap notice is new until it is seen, and stays dismissed for that person and year", () => {
  withStorage();
  expect(recapNotice(7, 2026)).toBe("new");
  markRecapNotice(7, 2026, "seen");
  expect(recapNotice(7, 2026)).toBe("seen");
  markRecapNotice(7, 2026, "dismissed");
  markRecapNotice(7, 2026, "seen");
  expect(recapNotice(7, 2026)).toBe("dismissed");
  expect(recapNotice(8, 2026)).toBe("new");
  expect(recapNotice(7, 2027)).toBe("new");
});

test("without storage the notice shows without confetti", () => {
  expect(recapNotice(7, 2026)).toBe("seen");
  expect(() => markRecapNotice(7, 2026, "dismissed")).not.toThrow();
});

test("opening an earlier year's recap leaves this year's card alone", () => {
  withStorage();
  dismissShownRecap(7, 2025, 2026);
  expect(recapNotice(7, 2026)).toBe("new");
  expect(recapNotice(7, 2025)).toBe("new");
  dismissShownRecap(7, 2026, 2026);
  expect(recapNotice(7, 2026)).toBe("dismissed");
});
