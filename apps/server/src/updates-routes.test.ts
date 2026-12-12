import { test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { staffSession, withDatabase } from "../test/database";

const STATUS = {
  schema: 1,
  checkedAt: "2026-12-09T19:00:00Z",
  running: "v1.4.2",
  latest: {
    version: "v1.4.3",
    publishedAt: null,
    notesUrl: "https://github.com/Paddlewheel-Inc/usercue/releases/tag/v1.4.3",
  },
  nextMajor: null,
  state: "idle",
  step: null,
  schedule: {
    enabled: false,
    start: "02:00",
    end: "03:00",
    timeZone: "UTC",
    supported: true,
    reason: null,
  },
  last: null,
};

function controlFolder() {
  const dir = mkdtempSync(join(tmpdir(), "usercue-control-"));
  mkdirSync(join(dir, "status"));
  mkdirSync(join(dir, "requests"));
  return dir;
}

const setup = (dir: string) =>
  staffSession +
  `
  import { writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
  import { env } from "./apps/server/src/env";
  import { sessionKey } from "./apps/server/src/secret";
  const dir = ${JSON.stringify(dir)};
  const base = ${JSON.stringify(STATUS)};
  env.controlDir = dir;
  const writeStatus = (overrides = {}) =>
    writeFileSync(dir + "/status/status.json", JSON.stringify({ ...base, ...overrides }));
  const call = async (method, path, body, cookie = headers.Cookie) => {
    const res = await app.request("/api/updates" + path, {
      method,
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  const admins = await db
    .query("INSERT INTO roles (name, permissions) VALUES (?, ?) RETURNING id")
    .get("Admins", JSON.stringify(["dashboard", "manage_settings"]));
  const admin = (await db
    .query("INSERT INTO users (name, email, role_id) VALUES ('Admin', 'admin@example.test', ?) RETURNING id")
    .get(admins.id)).id;
  await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(admin, admins.id);
  const token = crypto.randomUUID();
  await db
    .query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
    .run(sessionKey(token), admin, 4102444800);
  const asAdmin = "sid=" + token;
  writeStatus();
`;

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "owners see the status and others with Manage settings can only read it",
  async () => {
    const dir = controlFolder();
    try {
      await withDatabase(
        setup(dir) +
          `
        const owner = await call("GET", "/status");
        assert.equal(owner.status, 200);
        assert.equal(owner.json.mode, "managed");
        assert.equal(owner.json.canManage, true);
        assert.equal(owner.json.status.latest.version, "v1.4.3");
        assert.deepEqual(owner.json.pending, { update: null, schedule: false, check: false });
        assert.equal(owner.json.status.checkRequest, null);
        assert.match(owner.json.running, /^v\\d+\\.\\d+\\.\\d+/);

        const other = await call("GET", "/status", undefined, asAdmin);
        assert.equal(other.status, 200);
        assert.equal(other.json.canManage, false);
        assert.equal((await call("POST", "/update", { version: "v1.4.3" }, asAdmin)).status, 403);
        const schedule = { enabled: true, start: "02:00", end: "03:00", timeZone: "UTC" };
        const refused = await call("PUT", "/schedule", schedule, asAdmin);
        assert.equal(refused.status, 403);
        assert.equal(refused.json.error, "Only owners can update UserCue or change when it updates.");
        assert.equal((await call("POST", "/check", {}, asAdmin)).status, 403);
        assert.equal(existsSync(dir + "/requests/update"), false);
        assert.equal(existsSync(dir + "/requests/check"), false);

        assert.equal((await call("GET", "/status", undefined, "")).status, 401);

        writeFileSync(dir + "/status/status.json", '{"schema":1,"running":"$(id)"}');
        assert.equal((await call("GET", "/status")).json.status, null);
        env.controlDir = "";
        assert.equal((await call("GET", "/status")).json.mode, "manual");
      `,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "Update now writes one request, is audited, and refuses repeats and other versions",
  async () => {
    const dir = controlFolder();
    try {
      await withDatabase(
        setup(dir) +
          `
        const other = await call("POST", "/update", { version: "v2.0.0" });
        assert.equal(other.status, 400);
        assert.equal(other.json.error, "That version can't be installed from here.");

        const first = await call("POST", "/update", { version: "v1.4.3" });
        assert.equal(first.status, 200, JSON.stringify(first.json));
        assert.match(first.json.id, /^[0-9a-f-]{36}$/);
        assert.equal(
          readFileSync(dir + "/requests/update", "utf8"),
          "id=" + first.json.id + "\\nversion=v1.4.3\\n",
        );
        const audit = await db.query("SELECT action, summary FROM audit_log ORDER BY id DESC LIMIT 1").get();
        assert.equal(audit.action, "update.request");
        assert.match(audit.summary, /v1\\.4\\.3/);

        const again = await call("POST", "/update", { version: "v1.4.3" });
        assert.equal(again.status, 409);
        assert.equal(again.json.error, "An update is already waiting or running.");
        assert.equal((await call("GET", "/status")).json.pending.update, "v1.4.3");

        rmSync(dir + "/requests/update");
        writeStatus({ state: "updating", step: "backing_up" });
        assert.equal((await call("POST", "/update", { version: "v1.4.3" })).status, 409);

        writeStatus({ latest: null });
        assert.equal((await call("POST", "/update", { version: "v1.4.3" })).status, 400);

        writeStatus({ schedule: { ...base.schedule, supported: false, reason: "not_a_release" } });
        const unsupported = await call("POST", "/update", { version: "v1.4.3" });
        assert.equal(unsupported.status, 409);
        assert.equal(unsupported.json.error, "This server isn't set up to update itself. Run the install command again on the server to update it.");
        assert.equal(existsSync(dir + "/requests/update"), false);

        env.controlDir = "";
        assert.equal((await call("POST", "/update", { version: "v1.4.3" })).status, 409);
      `,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "schedule changes are validated, written for the server and audited",
  async () => {
    const dir = controlFolder();
    try {
      await withDatabase(
        setup(dir) +
          `
        const window = { enabled: true, start: "02:00", end: "03:00", timeZone: "UTC" };
        const same = await call("PUT", "/schedule", { ...window, end: "02:00" });
        assert.equal(same.status, 400);
        assert.equal(same.json.error, "Choose a window of 1 to 12 hours.");
        assert.equal((await call("PUT", "/schedule", { ...window, end: "15:00" })).status, 400);
        const zone = await call("PUT", "/schedule", { ...window, timeZone: "Mars/Base" });
        assert.equal(zone.status, 400);
        assert.equal(zone.json.error, "Choose a time zone from the list.");
        assert.equal((await call("PUT", "/schedule", { ...window, timeZone: "../../etc/passwd" })).status, 400);
        assert.equal((await call("PUT", "/schedule", { ...window, start: "2:00" })).status, 400);
        assert.equal(
          (await call("PUT", "/schedule", { ...window, start: "02:30", end: "04:00" })).status,
          400,
        );
        assert.equal((await call("PUT", "/schedule", { ...window, enabled: "yes" })).status, 400);
        assert.equal(existsSync(dir + "/requests/schedule"), false);

        const saved = await call("PUT", "/schedule", { enabled: true, start: "23:00", end: "01:00", timeZone: "Europe/London" });
        assert.equal(saved.status, 200, JSON.stringify(saved.json));
        assert.match(saved.json.id, /^[0-9a-f-]{36}$/);
        assert.equal(
          readFileSync(dir + "/requests/schedule", "utf8"),
          "id=" + saved.json.id + "\\nenabled=true\\nstart=23:00\\nend=01:00\\ntimezone=Europe/London\\n",
        );
        assert.equal((await call("GET", "/status")).json.pending.schedule, true);
        const audit = await db.query("SELECT action FROM audit_log ORDER BY id DESC LIMIT 1").get();
        assert.equal(audit.action, "update.schedule");

        const again = await call("PUT", "/schedule", window);
        assert.equal(again.status, 200);
        assert.notEqual(again.json.id, saved.json.id);
        assert.equal(
          readFileSync(dir + "/requests/schedule", "utf8"),
          "id=" + again.json.id + "\\nenabled=true\\nstart=02:00\\nend=03:00\\ntimezone=UTC\\n",
        );
      `,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "Check now writes one request for the server and reports its answer",
  async () => {
    const dir = controlFolder();
    try {
      await withDatabase(
        setup(dir) +
          `
        assert.equal((await call("POST", "/check", undefined, "")).status, 401);

        const first = await call("POST", "/check", {});
        assert.equal(first.status, 200, JSON.stringify(first.json));
        assert.match(first.json.id, /^[0-9a-f-]{36}$/);
        assert.equal(readFileSync(dir + "/requests/check", "utf8"), "id=" + first.json.id + "\\n");
        assert.equal((await call("GET", "/status")).json.pending.check, true);

        const again = await call("POST", "/check", {});
        assert.equal(again.status, 409);
        assert.equal(again.json.error, "The server is already checking for updates.");

        rmSync(dir + "/requests/check");
        writeStatus({ checkRequest: { id: first.json.id, result: "failed" } });
        const status = (await call("GET", "/status")).json;
        assert.deepEqual(status.status.checkRequest, { id: first.json.id, result: "failed" });
        assert.equal(status.pending.check, false);
        writeStatus({ checkRequest: { id: first.json.id, result: "$(id)" } });
        assert.equal((await call("GET", "/status")).json.status.checkRequest, null);

        writeStatus({ schedule: { ...base.schedule, supported: false, reason: "no_systemd" } });
        const unsupported = await call("POST", "/check", {});
        assert.equal(unsupported.status, 409);
        assert.equal(
          unsupported.json.error,
          "This server isn't set up to update itself, so it can't check for updates from here.",
        );
        assert.equal(existsSync(dir + "/requests/check"), false);

        env.controlDir = "";
        assert.equal((await call("POST", "/check", {})).status, 409);
      `,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
