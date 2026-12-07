import { describe, expect, test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";
import { ipAllowed, parseIpRule, parseIpRules } from "./ip-allow";

describe("ip rules", () => {
  test("parse addresses and ranges", () => {
    expect(parseIpRule("203.0.113.7")).toBe("203.0.113.7");
    expect(parseIpRule(" 10.0.0.0/8 ")).toBe("10.0.0.0/8");
    expect(parseIpRule("2001:DB8::/32")).toBe("2001:db8::/32");
    expect(parseIpRule("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(parseIpRule("10.0.0.0/33")).toBeNull();
    expect(parseIpRule("2001:db8::/129")).toBeNull();
    expect(parseIpRule("example.com")).toBeNull();
    expect(parseIpRule("10.0.0.1/8/1")).toBeNull();
    expect(parseIpRules(["1.2.3.4", "", "1.2.3.4"])).toEqual({ ok: true, rules: ["1.2.3.4"] });
    expect(parseIpRules(["1.2.3.4", "nope"])).toEqual({ ok: false, invalid: "nope" });
  });

  test("match addresses", () => {
    expect(ipAllowed(undefined, [])).toBe(true);
    expect(ipAllowed(undefined, ["10.0.0.0/8"])).toBe(false);
    expect(ipAllowed("10.20.30.40", ["10.0.0.0/8"])).toBe(true);
    expect(ipAllowed("::ffff:10.20.30.40", ["10.0.0.0/8"])).toBe(true);
    expect(ipAllowed("11.0.0.1", ["10.0.0.0/8"])).toBe(false);
    expect(ipAllowed("203.0.113.7", ["203.0.113.7"])).toBe(true);
    expect(ipAllowed("203.0.113.8", ["203.0.113.7"])).toBe(false);
    expect(ipAllowed("2001:db8:1::5", ["2001:db8::/32"])).toBe(true);
    expect(ipAllowed("2001:db9::5", ["2001:db8::/32"])).toBe(false);
    expect(ipAllowed("::1", ["::1", "127.0.0.1"])).toBe(true);
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL)("api keys only work from allowed addresses", () =>
  withDatabase(
    staffSession +
      `
    const from = (address) => ({ requestIP: () => ({ address }) });
    const bad = await app.request("/api/settings/api-keys", { method: "POST", headers,
      body: JSON.stringify({ name: "Bad", allowedIps: ["300.1.1.1"] }) });
    assert.equal(bad.status, 400);
    const create = await app.request("/api/settings/api-keys", { method: "POST", headers,
      body: JSON.stringify({ name: "Office", allowedIps: ["198.51.100.0/24", "2001:db8::/32"] }) });
    assert.equal(create.status, 201, await create.clone().text());
    const key = await create.json();
    assert.deepEqual(key.allowedIps, ["198.51.100.0/24", "2001:db8::/32"]);
    const auth = { Authorization: "Bearer " + key.key };
    assert.equal((await app.request("/api/v1/me", { headers: auth }, from("198.51.100.9"))).status, 200);
    assert.equal((await app.request("/api/v1/me", { headers: auth }, from("2001:db8::7"))).status, 200);
    const denied = await app.request("/api/v1/me", { headers: auth }, from("203.0.113.1"));
    assert.equal(denied.status, 403);
    assert.equal((await app.request("/api/v1/me", { headers: auth })).status, 403);
    const proxied = { ...auth, "X-Forwarded-For": "198.51.100.9" };
    assert.equal((await app.request("/api/v1/me", { headers: proxied }, from("203.0.113.1"))).status, 403);
    const cleared = await app.request("/api/settings/api-keys/" + key.id, { method: "PATCH", headers,
      body: JSON.stringify({ allowedIps: [] }) });
    assert.equal(cleared.status, 200);
    assert.deepEqual((await cleared.json()).allowedIps, []);
    assert.equal((await app.request("/api/v1/me", { headers: auth }, from("203.0.113.1"))).status, 200);
    const open = await app.request("/api/settings/api-keys", { method: "POST", headers,
      body: JSON.stringify({ name: "Anywhere" }) });
    const anywhere = await open.json();
    assert.deepEqual(anywhere.allowedIps, []);
    assert.equal((await app.request("/api/v1/me", { headers: { Authorization: "Bearer " + anywhere.key } })).status, 200);
  `,
  ),
);
