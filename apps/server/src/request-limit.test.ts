import { expect, test } from "bun:test";
import { clientAddress, fixedWindow } from "./request-limit";

test("buckets enforce limits, expire in order, and bound the number of identities", () => {
  const take = fixedWindow(2, 1, 2);
  expect([take("one", 0), take("one", 1), take("one", 2)]).toEqual([true, true, false]);
  expect(take("two", 3)).toBe(true);
  expect(take("three", 4)).toBe(false);
  expect(take("three", 1000)).toBe(true);
});

test("only configured proxy hops supply a client address", () => {
  const trusted = new Set(["192.0.2.1", "192.0.2.2"]);
  expect(clientAddress("192.0.2.3", "192.0.2.4", trusted)).toBe("192.0.2.3");
  expect(clientAddress("::ffff:192.0.2.1", "192.0.2.4, 192.0.2.2", trusted)).toBe("192.0.2.4");
  expect(clientAddress("192.0.2.1", "", trusted)).toBe("192.0.2.1");
});
