import { expect, test } from "bun:test";
import { installSteps } from "./install";

const iphone = (version: number) =>
  `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version}.0 Mobile/15E148 Safari/604.1`;
const mac =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const android = (browser: string) =>
  `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ${browser} Mobile Safari/537.36`;

test("install steps follow the device and browser", () => {
  expect(installSteps(iphone(18), 5)).toContain("Tap the Share button");
  expect(installSteps(iphone(26), 5)).toContain("three dots");
  expect(installSteps(mac, 5)).toContain("Tap the Share button");
  expect(installSteps(android("Chrome/140.0.0.0"), 5)).toContain("Install app");
  expect(installSteps(android("SamsungBrowser/28.0 Chrome/130.0.0.0"), 5)).toContain("Add page to");
});

test("desktops and in-app browsers get no install steps", () => {
  expect(installSteps(mac, 0)).toBeNull();
  expect(installSteps("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0", 0)).toBeNull();
  expect(installSteps(`${iphone(18)} Instagram 300.0`, 5)).toBeNull();
  expect(installSteps("Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) Chrome/140.0", 5)).toBeNull();
});
