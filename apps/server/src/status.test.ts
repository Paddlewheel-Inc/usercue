import { expect, test } from "bun:test";
import { withDatabase } from "../test/database";
import { checkJobs, overall } from "./status";

test("the jobs check goes stale after three missed ticks", () => {
  const minute = 60_000;
  const beat = (started: number, lastTick: number) => ({ started, lastTick, intervalMs: minute });
  expect(checkJobs(10 * minute, beat(0, 0))).toEqual({ status: "off", lastRunAt: null });
  expect(checkJobs(2 * minute, beat(minute, 0)).status).toBe("ok");
  expect(checkJobs(5 * minute, beat(minute, 0)).status).toBe("stale");
  expect(checkJobs(5 * minute, beat(minute, 4 * minute))).toEqual({
    status: "ok",
    lastRunAt: new Date(4 * minute).toISOString(),
  });
  expect(checkJobs(9 * minute, beat(minute, 4 * minute)).status).toBe("stale");
});

test("the overall state follows the checks", () => {
  const ok = { status: "ok" as const };
  expect(overall({ database: ok, jobs: { status: "off" } })).toBe("operational");
  expect(overall({ database: ok, jobs: ok })).toBe("operational");
  expect(overall({ database: ok, jobs: { status: "stale" } })).toBe("degraded");
  expect(overall({ database: { status: "failing" }, jobs: ok })).toBe("down");
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "anyone can read the status without signing in",
  () =>
    withDatabase(`
    import { app } from "./apps/server/src/app";
    import { version } from "./package.json";
    const res = await app.request("/api/status", { headers: { Origin: "https://bot.example.com" } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    const body = await res.json();
    assert.equal(body.status, "operational");
    assert.equal(body.version, version);
    assert.equal(body.checks.database.status, "ok");
    assert.equal(typeof body.checks.database.latencyMs, "number");
    assert.equal(body.checks.jobs.status, "off");
    assert.ok(body.uptime >= 0);
    assert.ok(!Number.isNaN(Date.parse(body.startedAt)));
  `),
  30000,
);
