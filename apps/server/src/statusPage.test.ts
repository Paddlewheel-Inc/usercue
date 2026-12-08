import { expect, test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";
import { privateAddress } from "./monitors";

test("private, loopback, and link-local addresses are recognised", () => {
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "172.20.0.5",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "[::1]",
    "not-an-ip",
  ]) {
    expect(privateAddress(address)).toBe(true);
  }
  for (const address of ["93.184.216.34", "1.1.1.1", "2606:4700:4700::1111"]) {
    expect(privateAddress(address)).toBe(false);
  }
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff add services to a status page that stays hidden until it is turned on",
  () =>
    withDatabase(
      staffSession +
        `
    import { env } from "./apps/server/src/env";
    import { runMonitors } from "./apps/server/src/monitors";
    let healthy = true;
    const target = Bun.serve({ port: 0, fetch: () => new Response("ok", { status: healthy ? 200 : 503 }) });
    const base = "http://127.0.0.1:" + target.port;
    const call = async (method, path, body, signedIn = true) => {
      const res = await app.request("/api/status-page" + path, {
        method,
        headers: signedIn ? headers : { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
      return { status: res.status, json: await res.json() };
    };
    try {
      assert.equal((await call("GET", "", undefined, false)).status, 404);

      const blocked = await call("POST", "/monitors", { name: "API", url: base + "/health" });
      assert.equal(blocked.status, 400);
      assert.equal(blocked.json.error, "Private addresses can't be monitored.");
      const metadata = await call("POST", "/monitors", { name: "Meta", url: "http://169.254.169.254/" });
      assert.equal(metadata.status, 400);
      const ftp = await call("POST", "/monitors", { name: "FTP", url: "ftp://example.com/" });
      assert.equal(ftp.status, 400);

      env.statusMonitorPrivate = true;
      const added = await call("POST", "/monitors", { name: "API", url: base + "/health" });
      assert.equal(added.status, 201);
      const api = added.json.monitors[0];
      assert.equal(api.state, "up");
      assert.equal(api.statusCode, 200);
      assert.equal(api.uptime, 100);
      assert.equal(api.days.length, 1);

      const site = await call("POST", "/monitors", { name: "Site", url: base + "/" });
      const siteId = site.json.monitors[1].id;
      healthy = false;
      const checked = await call("POST", "/monitors/" + siteId + "/check");
      assert.equal(checked.json.monitors[1].state, "down");
      assert.equal(checked.json.monitors[1].error, "HTTP 503");
      assert.equal((await call("POST", "/monitors/" + siteId + "/check")).status, 429);

      await db.exec("UPDATE status_monitors SET checked_at = checked_at - 600");
      await runMonitors();
      const after = await call("GET", "/settings");
      assert.deepEqual(after.json.monitors.map((m) => m.state), ["down", "down"]);
      assert.equal(after.json.monitors[0].uptime, 50);

      const order = await call("PUT", "/monitors/order", { ids: [siteId, api.id] });
      assert.deepEqual(order.json.monitors.map((m) => m.name), ["Site", "API"]);
      assert.equal((await call("PUT", "/monitors/order", { ids: [siteId] })).status, 400);

      const turnedOn = await call("PUT", "/settings", { enabled: true, title: "", intro: "Live checks" });
      assert.equal(turnedOn.json.enabled, true);
      const visitor = await call("GET", "", undefined, false);
      assert.equal(visitor.status, 200);
      assert.equal(visitor.json.title, "System status");
      assert.equal(visitor.json.intro, "Live checks");
      assert.deepEqual(visitor.json.monitors.map((m) => m.name), ["Site", "API"]);
      assert.equal("url" in visitor.json.monitors[0], false);
      assert.equal("error" in visitor.json.monitors[0], false);
      assert.equal((await app.request("/api/auth/me").then((r) => r.json())).statusPageEnabled, true);

      assert.equal((await call("PUT", "/settings", { enabled: false, title: "", intro: "" }, false)).status, 401);
      const removed = await call("DELETE", "/monitors/" + siteId);
      assert.deepEqual(removed.json.monitors.map((m) => m.name), ["API"]);
      const days = await db.query("SELECT COUNT(*)::int AS n FROM status_monitor_days WHERE monitor_id = ?").get(siteId);
      assert.equal(days.n, 0);
    } finally {
      target.stop(true);
    }
  `,
    ),
  30000,
);
