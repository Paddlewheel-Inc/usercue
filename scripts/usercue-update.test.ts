import { afterAll, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dir, "usercue-update.sh");
const root = mkdtempSync(join(tmpdir(), "usercue-update-"));
const bin = join(root, "bin");
const upstream = join(root, "upstream");
const systemdDir = join(root, "systemd");
const systemdRuntime = join(root, "systemd-runtime");
const zoneinfo = join(root, "zoneinfo");
const binDir = join(root, "usr-local-bin");
const lock = join(root, "update.lock");
const callLog = join(root, "calls.log");
const official = "https://github.com/Paddlewheel-Inc/usercue.git";
const registry = "ghcr.io/paddlewheel-inc/usercue";
const checkId = "6b0d9f2e-8c41-4a7e-b3d5-1f2e3a4b5c6d";
let installs = 0;

const gitEnv = {
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: `url.file://${upstream}.insteadOf`,
  GIT_CONFIG_VALUE_0: official,
  GIT_AUTHOR_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.test",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.test",
};

function run(command: string[], cwd?: string) {
  const result = Bun.spawnSync(command, { cwd, env: { ...process.env, ...gitEnv } });
  if (result.exitCode) throw new Error(`${command.join(" ")}: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}

function git(dir: string, ...args: string[]) {
  return run(["git", "-C", dir, ...args]);
}

function stub(name: string, body: string) {
  const path = join(bin, name);
  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
}

function makeUpstream(tags: string[]) {
  rmSync(upstream, { recursive: true, force: true });
  mkdirSync(upstream);
  git(upstream, "init", "-q", "-b", "main");
  for (const tag of tags) {
    writeFileSync(join(upstream, "docker-compose.yml"), `services: {} # ${tag}\n`);
    git(upstream, "add", "docker-compose.yml");
    git(upstream, "commit", "-qm", tag);
    git(upstream, "tag", tag);
  }
  writeFileSync(join(upstream, "docker-compose.yml"), "services: {} # main\n");
  git(upstream, "add", "docker-compose.yml");
  git(upstream, "commit", "-qm", "main");
}

function makeInstall(version: string, envOverrides: Record<string, string> = {}) {
  const dir = join(root, `install-${++installs}`);
  run(["git", "clone", "-q", official, dir]);
  if (version) git(dir, "checkout", "-q", "--detach", version);
  const settings: Record<string, string> = {
    PORT: "3000",
    USERCUE_VERSION: version,
    USERCUE_IMAGE: version ? `${registry}:${version}` : `${registry}:latest`,
    USERCUE_MANAGED_IMAGE: version ? `${registry}:${version}` : `${registry}:latest`,
    USERCUE_PULL_POLICY: "always",
    USERCUE_DEPLOY_REF: "",
    USERCUE_AUTO_UPDATES: "off",
    USERCUE_UPDATE_WINDOW: "02:00-03:00",
    USERCUE_UPDATE_TIMEZONE: "UTC",
    ...envOverrides,
  };
  writeFileSync(
    join(dir, ".env"),
    `${Object.entries(settings)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n")}\n`,
  );
  mkdirSync(join(dir, "control", "requests"), { recursive: true });
  mkdirSync(join(dir, "control", "status"), { recursive: true });
  return dir;
}

function runScript(args: string[], stubEnv: Record<string, string> = {}, dir = "") {
  const result = Bun.spawnSync(["bash", script, ...args], {
    env: {
      ...process.env,
      ...gitEnv,
      PATH: `${bin}:${process.env.PATH}`,
      USERCUE_DIR: dir,
      USERCUE_LOCK: lock,
      USERCUE_LOCK_WAIT: "10",
      USERCUE_SYSTEMD_DIR: systemdDir,
      USERCUE_SYSTEMD_RUNTIME: systemdRuntime,
      USERCUE_ZONEINFO: zoneinfo,
      USERCUE_BIN_DIR: binDir,
      USERCUE_HEALTH_TIMEOUT: "4",
      USERCUE_APP_UID: String(process.getuid?.() ?? 1000),
      USERCUE_RELEASES_API: "https://api.github.invalid/releases/tags",
      COMMAND_LOG: callLog,
      STUB_DIR: dir,
      ...stubEnv,
    },
  });
  return {
    code: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

function readStatus(dir: string) {
  return JSON.parse(readFileSync(join(dir, "control", "status", "status.json"), "utf8"));
}

function readSetting(dir: string, key: string) {
  return readFileSync(join(dir, ".env"), "utf8")
    .split("\n")
    .find((line) => line.startsWith(`${key}=`))
    ?.slice(key.length + 1);
}

function writeRequest(dir: string, name: string, content: string) {
  writeFileSync(join(dir, "control", "requests", name), content);
}

function calls() {
  return readFileSync(callLog, "utf8");
}

function holdLock() {
  const holder = Bun.spawn(["flock", "-o", lock, "sleep", "30"]);
  for (let i = 0; i < 100; i++) {
    if (Bun.spawnSync(["flock", "-n", lock, "true"]).exitCode !== 0) break;
    Bun.sleepSync(20);
  }
  return { release: () => holder.kill() };
}

mkdirSync(bin);
mkdirSync(systemdDir);
mkdirSync(binDir);
mkdirSync(systemdRuntime);
mkdirSync(join(zoneinfo, "Europe"), { recursive: true });
writeFileSync(join(zoneinfo, "UTC"), "");
writeFileSync(join(zoneinfo, "Europe", "London"), "");
stub("sleep", "exit 0");
stub("systemctl", 'echo "systemctl $*" >> "$COMMAND_LOG"; [ "$*" != "${STUB_SYSTEMCTL_FAIL:-}" ]');
stub(
  "systemd-analyze",
  'echo "systemd-analyze $*" >> "$COMMAND_LOG"; [ -z "${STUB_CALENDAR_FAIL:-}" ] && { [ -z "${STUB_ZONES_FAIL:-}" ] || [ "${*##* }" = UTC ]; }',
);
stub(
  "df",
  `echo "df $*" >> "$COMMAND_LOG"
echo "Filesystem 1024-blocks Used Available Capacity Mounted on"
echo "/dev/fixture 100000000 1 \${STUB_FREE_KB:-100000000} 1% /"`,
);
stub(
  "docker",
  `case "$*" in
  "compose run "*) echo "docker $* [pull=\${USERCUE_PULL_POLICY:-}]" >> "$COMMAND_LOG" ;;
  *) echo "docker $*" >> "$COMMAND_LOG" ;;
esac
if [ -n "\${STUB_FAIL_ON:-}" ]; then case "$*" in *"$STUB_FAIL_ON"*) exit 1 ;; esac; fi
if [ -n "\${STUB_KILL_ON:-}" ]; then case "$*" in *"$STUB_KILL_ON"*) kill -9 "$PPID"; exit 1 ;; esac; fi
if [ -n "\${STUB_SIGNAL_ON:-}" ]; then case "$*" in *"$STUB_SIGNAL_ON"*) kill "-$STUB_SIGNAL" "$PPID" ;; esac; fi
case "$*" in
  "pull "*)
    cp "$STUB_DIR/control/status/status.json" "$STUB_DIR/status-during-pull.json" 2>/dev/null
    if [ -n "\${STUB_SCHEDULE_DURING_PULL:-}" ]; then
      printf 'enabled=true\\nstart=04:00\\nend=05:00\\ntimezone=UTC\\n' > "$STUB_DIR/control/requests/schedule"
      printf 'x\\n' > "$STUB_DIR/control/requests/junk"
    fi
    if [ -n "\${STUB_CHECK_DURING_PULL:-}" ]; then
      printf 'id=${checkId}\\n' > "$STUB_DIR/control/requests/check"
    fi
    [ -z "\${STUB_PULL_FAIL:-}" ] || exit 1 ;;
  *"psql"*) echo "\${STUB_DB_BYTES:-1000000}" ;;
  *"pg_isready"*)
    tries=$(cat "$STUB_DIR/pg-tries" 2>/dev/null || echo 0)
    echo $((tries + 1)) > "$STUB_DIR/pg-tries"
    [ "$tries" -ge "\${STUB_PG_STARTING:-0}" ] || exit 2 ;;
  *"--entrypoint du app"*) printf '%s\\t/data\\n' "\${STUB_UPLOADS_KB:-100}" ;;
  *"pg_dump"*) echo DUMP ;;
  *"--entrypoint tar app -C /data -cf -"*) echo TAR ;;
  *"pg_restore"*) cat > /dev/null ;;
  *"--entrypoint sh app"*)
    cp "$STUB_DIR/.env" "$STUB_DIR/env-during-uploads"
    cat > /dev/null ;;
  "compose ps -q app") echo cid123 ;;
  "image ls "*) printf '%s\\n' \${STUB_IMAGES:-} ;;
  "inspect --format {{.Image}} cid123") echo sha256:abc123 ;;
esac
exit 0`,
);
stub(
  "curl",
  `echo "curl $*" >> "$COMMAND_LOG"
case "$*" in
  */api/version*)
    [ -n "\${STUB_ROLLBACK_BROKEN:-}" ] && exit 7
    image=$(sed -n 's/^USERCUE_IMAGE=//p' "$STUB_DIR/.env")
    tag="\${image##*:}"
    case "$image" in usercue-rollback:*) tag=v1.4.1 ;; esac
    [ "$tag" = latest ] && tag=v1.4.1
    [ -n "\${STUB_BROKEN:-}" ] && [ "$tag" = "$STUB_BROKEN" ] && exit 7
    printf '{"version":"%s","revision":"fixture"}' "\${tag#v}" ;;
  */releases/tags/*)
    [ -f "$STUB_DIR/status-during-check.json" ] ||
      cp "$STUB_DIR/control/status/status.json" "$STUB_DIR/status-during-check.json" 2>/dev/null
    [ -n "\${STUB_RELEASE_DATE:-}" ] || exit 22
    printf '{"tag_name":"%s","published_at": "%s"}' "\${*##*/}" "$STUB_RELEASE_DATE" ;;
  *) exit 6 ;;
esac`,
);

beforeEach(() => writeFileSync(callLog, ""));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("check reports the newest stable release in the running major", () => {
  makeUpstream(["v1.4.1", "v1.4.2", "v1.4.3", "v1.5.0-rc.1", "v2.0.0"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["check"], {}, dir).code).toBe(0);
  const status = readStatus(dir);
  expect(status.schema).toBe(1);
  expect(status.running).toBe("v1.4.2");
  expect(status.latest.version).toBe("v1.4.3");
  expect(status.latest.notesUrl).toBe(
    "https://github.com/Paddlewheel-Inc/usercue/releases/tag/v1.4.3",
  );
  expect(status.latest.publishedAt).toBeNull();
  expect(status.nextMajor.version).toBe("v2.0.0");
  expect(status.state).toBe("idle");
  expect(status.step).toBeNull();
  expect(status.schedule).toEqual({
    enabled: false,
    start: "02:00",
    end: "03:00",
    timeZone: "UTC",
    supported: true,
    reason: null,
  });
  expect(status.last).toBeNull();
  expect(status.updateRequest).toBeNull();
});

test("check leaves latest empty on the newest release and skips failed versions", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  writeFileSync(join(dir, ".update-skip"), "v1.4.3\n");
  expect(runScript(["check"], {}, dir).code).toBe(0);
  const status = readStatus(dir);
  expect(status.latest).toBeNull();
  expect(status.nextMajor).toBeNull();
});

test("check records the release date when the releases API answers", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["check"], { STUB_RELEASE_DATE: "2026-12-12T10:00:00Z" }, dir);
  expect(readStatus(dir).latest.publishedAt).toBe("2026-12-12T10:00:00Z");
});

test("check ignores a release date that isn't a plain timestamp", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["check"], { STUB_RELEASE_DATE: "2026-12-12T10:00:00Z<b>" }, dir);
  expect(readStatus(dir).latest.publishedAt).toBeNull();
});

test("a registry saved in .env is used when systemd runs the script without it", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const other = "localhost:5000/usercue";
  const dir = makeInstall("v1.4.2", {
    USERCUE_REGISTRY: other,
    USERCUE_IMAGE: `${other}:v1.4.2`,
    USERCUE_MANAGED_IMAGE: `${other}:v1.4.2`,
  });
  expect(runScript(["check"], {}, dir).code).toBe(0);
  expect(readStatus(dir).schedule).toMatchObject({ supported: true, reason: null });
  expect(runScript(["run"], {}, dir).code).toBe(0);
  expect(calls()).toContain(`docker pull -q ${other}:v1.4.3`);
  expect(readSetting(dir, "USERCUE_IMAGE")).toBe(`${other}:v1.4.3`);
  const odd = makeInstall("v1.4.2", { USERCUE_REGISTRY: "bad registry;" });
  expect(runScript(["check"], {}, odd).code).toBe(0);
  expect(readStatus(odd).schedule).toMatchObject({ supported: true, reason: null });
});

test("check marks branch installs as unsupported", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2", { USERCUE_DEPLOY_REF: "main", USERCUE_VERSION: "" });
  runScript(["check"], {}, dir);
  const status = readStatus(dir);
  expect(status.running).toBeNull();
  expect(status.schedule.supported).toBe(false);
  expect(status.schedule.reason).toBe("not_a_release");
});

test("check marks servers without systemd as unsupported", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  runScript(["check"], { USERCUE_SYSTEMD_RUNTIME: join(root, "missing") }, dir);
  expect(readStatus(dir).schedule).toMatchObject({ supported: false, reason: "no_systemd" });
});

test("status prints the status file", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  runScript(["check"], {}, dir);
  expect(JSON.parse(runScript(["status"], {}, dir).stdout).running).toBe("v1.4.2");
});

test("an unknown command fails with usage", () => {
  const result = runScript(["dance"], {}, makeInstall(""));
  expect(result.code).toBe(64);
  expect(result.stderr).toContain("Usage");
});

function backupNames(dir: string) {
  return readdirSync(join(dir, "backups")).sort();
}

test("run updates to the newest release, keeps a backup and prunes to three", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  for (const stamp of ["20261201T020000Z", "20261202T020000Z", "20261203T020000Z"]) {
    mkdirSync(join(dir, "backups", `${stamp}-v1.4.1`), { recursive: true });
  }
  expect(runScript(["run", "--scheduled"], {}, dir).code).toBe(0);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.3");
  expect(readSetting(dir, "USERCUE_IMAGE")).toBe(`${registry}:v1.4.3`);
  expect(git(dir, "describe", "--tags", "--exact-match")).toBe("v1.4.3");
  const backups = backupNames(dir);
  expect(backups).toHaveLength(3);
  expect(backups[0]).toBe("20261202T020000Z-v1.4.1");
  const newest = backups.at(-1) ?? "";
  expect(newest).toMatch(/^\d{8}T\d{6}Z-v1\.4\.2$/);
  const meta = readFileSync(join(dir, "backups", newest, "meta"), "utf8");
  expect(meta).toContain("version=v1.4.2");
  expect(meta).toContain(`image=${registry}:v1.4.2`);
  expect(meta).toContain("image_id=sha256:abc123");
  expect(readFileSync(join(dir, "backups", newest, "db.dump"), "utf8")).toBe("DUMP\n");
  expect(readFileSync(join(dir, "backups", newest, "uploads.tar"), "utf8")).toBe("TAR\n");
  expect(readFileSync(join(dir, "backups", newest, "env"), "utf8")).toContain(
    "USERCUE_VERSION=v1.4.2",
  );
  const status = readStatus(dir);
  expect(status.running).toBe("v1.4.3");
  expect(status.latest).toBeNull();
  expect(status.state).toBe("idle");
  expect(status.last).toMatchObject({ from: "v1.4.2", to: "v1.4.3", result: "ok", reason: null });
  expect(calls()).toMatch(
    /pull .*:v1\.4\.3[\s\S]*compose stop app[\s\S]*pg_dump[\s\S]*tag sha256:abc123 usercue-rollback:\d{8}T\d{6}Z[\s\S]*up -d --pull never/,
  );
  expect(calls()).toContain("image rm usercue-rollback:20261201T020000Z");
});

function releaseWithScript(tag: string, content: string) {
  mkdirSync(join(upstream, "scripts"), { recursive: true });
  writeFileSync(join(upstream, "scripts", "usercue-update.sh"), content);
  git(upstream, "add", "scripts/usercue-update.sh");
  git(upstream, "commit", "-qm", tag);
  git(upstream, "tag", tag);
}

test("after an update, the new release's script writes the timers", () => {
  makeUpstream(["v1.4.2"]);
  releaseWithScript(
    "v1.4.3",
    readFileSync(script, "utf8").replace(
      "Description=Update UserCue to the newest stable release",
      "Description=Update UserCue from v1.4.3",
    ),
  );
  const dir = makeInstall("v1.4.2");
  expect(runScript(["units"], {}, dir).code).toBe(0);
  const started = Date.now();
  expect(runScript(["run"], {}, dir).code).toBe(0);
  expect(Date.now() - started).toBeLessThan(8000);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.3");
  expect(readFileSync(join(systemdDir, "usercue-update.service"), "utf8")).toContain(
    "Description=Update UserCue from v1.4.3",
  );
  expect(readFileSync(join(dir, "logs", "update.log"), "utf8")).not.toContain(
    "Another update task is still running.",
  );
  expect(readStatus(dir)).toMatchObject({ state: "idle", running: "v1.4.3" });
});

test("a release whose script predates this leaves the timers to the running script", () => {
  makeUpstream(["v1.4.2"]);
  releaseWithScript("v1.4.3", '#!/bin/bash\necho "old release script $*" >> "$COMMAND_LOG"\n');
  const dir = makeInstall("v1.4.2");
  expect(runScript(["units"], {}, dir).code).toBe(0);
  rmSync(join(systemdDir, "usercue-update.timer"));
  expect(runScript(["run"], {}, dir).code).toBe(0);
  expect(calls()).not.toContain("old release script");
  expect(existsSync(join(systemdDir, "usercue-update.timer"))).toBe(true);
});

test("an error after a good switch isn't reported as a rollback", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["units"], {}, dir);
  const result = runScript(["run"], { STUB_SYSTEMCTL_FAIL: "daemon-reload" }, dir);
  expect(result.code).not.toBe(0);
  expect([10, 11, 12]).not.toContain(result.code);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.3");
  expect(readStatus(dir).last).toMatchObject({ result: "ok", to: "v1.4.3" });
});

test("run does nothing on the newest release", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["run"], {}, dir).code).toBe(0);
  expect(calls()).not.toContain("compose stop app");
  expect(readStatus(dir).last).toBeNull();
});

test("run rolls back to the backup when the new version never answers", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  const result = runScript(
    ["run", "--scheduled"],
    { STUB_BROKEN: "v1.4.3", USERCUE_HEALTH_TIMEOUT: "2" },
    dir,
  );
  expect(result.code).toBe(10);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.2");
  expect(readSetting(dir, "USERCUE_IMAGE")).toBe(`${registry}:v1.4.2`);
  expect(git(dir, "describe", "--tags", "--exact-match")).toBe("v1.4.2");
  expect(calls()).toMatch(/dropdb[\s\S]*createdb[\s\S]*pg_restore[\s\S]*tar -C \/data -xf -/);
  expect(readFileSync(join(dir, ".update-skip"), "utf8")).toContain("v1.4.3");
  const status = readStatus(dir);
  expect(status.last).toMatchObject({ from: "v1.4.2", to: "v1.4.3", result: "rolled_back" });
  expect(status.latest).toBeNull();
  expect(status.state).toBe("idle");
});

test("run reports restore_failed and keeps the backup when the old version fails too", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  const result = runScript(
    ["run"],
    { STUB_ROLLBACK_BROKEN: "1", USERCUE_HEALTH_TIMEOUT: "2" },
    dir,
  );
  expect(result.code).toBe(11);
  expect(readStatus(dir).last.result).toBe("restore_failed");
  expect(backupNames(dir)).toHaveLength(1);
});

test("run reports the download before anything stops", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["run", "--requested"], {}, dir).code).toBe(0);
  const during = JSON.parse(readFileSync(join(dir, "status-during-pull.json"), "utf8"));
  expect(during).toMatchObject({ state: "updating", step: "downloading" });
  expect(readStatus(dir)).toMatchObject({ state: "idle", step: null });
});

test("run changes nothing when the image can't be pulled or space is short", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["run"], { STUB_PULL_FAIL: "1" }, dir).code).toBe(12);
  expect(readStatus(dir).last).toMatchObject({ result: "image_unavailable", to: "v1.4.3" });
  expect(readStatus(dir)).toMatchObject({ state: "idle", step: null });
  expect(runScript(["run"], { STUB_FREE_KB: "1000", STUB_DB_BYTES: "1000000000" }, dir).code).toBe(
    12,
  );
  expect(readStatus(dir).last).toMatchObject({ result: "no_space", to: "v1.4.3" });
  expect(readStatus(dir)).toMatchObject({ state: "idle", step: null });
  expect(calls()).not.toContain("compose stop app");
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.2");
  expect(existsSync(join(dir, ".update-skip"))).toBe(false);
});

test("a second run waits for the lock instead of running alongside", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  const held = holdLock();
  try {
    expect(runScript(["run"], { USERCUE_LOCK_WAIT: "1" }, dir).code).toBe(4);
    expect(calls()).not.toContain("pull");
  } finally {
    held.release();
  }
});

test("restore returns to the newest backup and skips the version it left", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["run"], {}, dir).code).toBe(0);
  writeFileSync(callLog, "");
  expect(runScript(["restore"], {}, dir).code).toBe(0);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.2");
  expect(git(dir, "describe", "--tags", "--exact-match")).toBe("v1.4.2");
  expect(calls()).toMatch(/compose stop app[\s\S]*pg_restore[\s\S]*tar -C \/data -xf -/);
  expect(readFileSync(join(dir, ".update-skip"), "utf8")).toContain("v1.4.3");
  expect(readStatus(dir).last).toMatchObject({ from: "v1.4.3", to: "v1.4.2", result: "restored" });
});

test("restore refuses a backup name that isn't one", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["restore", "../../etc"], {}, dir).code).toBe(5);
  expect(calls()).not.toContain("compose stop app");
});

test("run --to accepts only a newer stable release in the same major", () => {
  makeUpstream(["v1.4.2", "v1.4.3", "v2.0.0"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["run", "--to", "v2.0.0"], {}, dir).code).toBe(64);
  expect(runScript(["run", "--to", "v1.4.1"], {}, dir).code).toBe(64);
  expect(runScript(["run", "--to", "main"], {}, dir).code).toBe(64);
  expect(calls()).not.toContain("pull");
});

test("run --to crosses a major version only with --allow-major, and never goes back", () => {
  makeUpstream(["v1.4.2", "v2.0.0"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["run", "--to", "v1.4.1", "--allow-major"], {}, dir).code).toBe(64);
  expect(runScript(["run", "--to", "v1.4.2", "--allow-major"], {}, dir).code).toBe(64);
  const result = runScript(["run", "--to", "v2.0.0", "--allow-major"], {}, dir);
  expect(result.code).toBe(0);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v2.0.0");
  expect(readSetting(dir, "USERCUE_IMAGE")).toBe(`${registry}:v2.0.0`);
});

test("rollback from a latest install pins the image that was running", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("", {
    USERCUE_IMAGE: `${registry}:latest`,
    USERCUE_MANAGED_IMAGE: `${registry}:latest`,
  });
  const result = runScript(
    ["run", "--to", "v1.4.3"],
    { STUB_BROKEN: "v1.4.3", USERCUE_HEALTH_TIMEOUT: "2" },
    dir,
  );
  expect(result.code).toBe(10);
  expect(readSetting(dir, "USERCUE_IMAGE")).toMatch(/^usercue-rollback:\d{8}T\d{6}Z$/);
  expect(readSetting(dir, "USERCUE_MANAGED_IMAGE")).toBe(readSetting(dir, "USERCUE_IMAGE"));
  expect(readSetting(dir, "USERCUE_PULL_POLICY")).toBe("never");
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("");
});

test("run moves a latest install to a release", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("", {
    USERCUE_IMAGE: `${registry}:latest`,
    USERCUE_MANAGED_IMAGE: `${registry}:latest`,
  });
  expect(runScript(["run", "--to", "v1.4.3"], {}, dir).code).toBe(0);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.3");
  expect(readSetting(dir, "USERCUE_IMAGE")).toBe(`${registry}:v1.4.3`);
  expect(backupNames(dir)[0]).toMatch(/^\d{8}T\d{6}Z-unknown$/);
});

test("an update request runs the update when it names the newest version", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  writeRequest(dir, "update", "version=v1.4.3\n");
  expect(runScript(["requests"], {}, dir).code).toBe(0);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.3");
  expect(readdirSync(join(dir, "control", "requests"))).toEqual([]);
  expect(readStatus(dir).last).toMatchObject({ result: "ok", to: "v1.4.3" });
});

test("an update request for any other version is dropped", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  writeRequest(dir, "update", "version=v1.4.9\n");
  expect(runScript(["requests"], {}, dir).code).toBe(0);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.2");
  expect(calls()).not.toContain("pull");
  expect(readdirSync(join(dir, "control", "requests"))).toEqual([]);
});

test("a refused update request is reported against its id, without touching the last result", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  const id = "3f1c2b9e-1d4a-4c55-9a8e-2b7d6c5e4f30";
  writeRequest(dir, "update", `id=${id}\nversion=v1.4.2\n`);
  expect(runScript(["requests"], {}, dir).code).toBe(0);
  expect(readStatus(dir)).toMatchObject({
    state: "idle",
    step: null,
    last: null,
    updateRequest: { id, result: "refused" },
  });
  expect(calls()).not.toContain("pull");
  writeRequest(dir, "update", "id=not ok\nversion=v1.4.9\n");
  runScript(["requests"], {}, dir);
  expect(readStatus(dir).updateRequest).toEqual({ id, result: "refused" });
  const newer = "5b2e8c1d-4a3f-4e6b-9c7d-1f2a3b4c5d6e";
  writeRequest(dir, "update", `id=${newer}\nversion=v1.4.3\nnotes=yes\n`);
  expect(runScript(["requests"], {}, dir).code).toBe(0);
  expect(readStatus(dir).updateRequest).toEqual({ id: newer, result: "refused" });
  expect(calls()).not.toContain("pull");
  const other = "9a8e2b7d-1d4a-4c55-3f1c-6c5e4f302b9e";
  writeRequest(dir, "update", `id=${other}\nversion=v1.4.3\n`);
  expect(runScript(["requests"], {}, dir).code).toBe(0);
  expect(readStatus(dir).last).toMatchObject({ result: "ok", to: "v1.4.3" });
  expect(readStatus(dir).updateRequest).toEqual({ id: newer, result: "refused" });
});

test("a schedule request updates .env and the timer, including windows over midnight", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  runScript(["units"], {}, dir);
  writeRequest(dir, "schedule", "enabled=true\nstart=23:00\nend=01:00\ntimezone=Europe/London\n");
  expect(runScript(["requests"], {}, dir).code).toBe(0);
  expect(readSetting(dir, "USERCUE_AUTO_UPDATES")).toBe("on");
  expect(readSetting(dir, "USERCUE_UPDATE_WINDOW")).toBe("23:00-01:00");
  expect(readSetting(dir, "USERCUE_UPDATE_TIMEZONE")).toBe("Europe/London");
  const timer = readFileSync(join(systemdDir, "usercue-update.timer"), "utf8");
  expect(timer).toContain("OnCalendar=*-*-* 23:00:00 Europe/London");
  expect(timer).toContain("RandomizedDelaySec=7200");
  expect(calls()).toContain("systemd-analyze calendar *-*-* 23:00:00 Europe/London");
  expect(calls()).toContain("systemctl enable --now usercue-update.timer");
  expect(readStatus(dir).schedule).toMatchObject({
    enabled: true,
    start: "23:00",
    end: "01:00",
    timeZone: "Europe/London",
  });
});

test("windows are in whole hours, whether asked for or found in .env", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2", { USERCUE_UPDATE_WINDOW: "02:30-04:00" });
  expect(runScript(["check"], {}, dir).code).toBe(0);
  expect(readStatus(dir).schedule).toMatchObject({ start: "02:00", end: "03:00" });
  const id = "3f1c2b9e-1d4a-4c55-9a8e-2b7d6c5e4f30";
  writeRequest(dir, "schedule", `id=${id}\nenabled=true\nstart=04:30\nend=06:00\ntimezone=UTC\n`);
  expect(runScript(["requests"], {}, dir).code).toBe(0);
  expect(readStatus(dir).scheduleRequest).toEqual({ id, result: "refused" });
  expect(readSetting(dir, "USERCUE_UPDATE_WINDOW")).toBe("02:30-04:00");
});

test("a schedule request the system calendar rejects changes nothing", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  writeRequest(dir, "schedule", "enabled=true\nstart=04:00\nend=05:00\ntimezone=UTC\n");
  runScript(["requests"], { STUB_CALENDAR_FAIL: "1" }, dir);
  expect(readSetting(dir, "USERCUE_UPDATE_WINDOW")).toBe("02:00-03:00");
  expect(readSetting(dir, "USERCUE_AUTO_UPDATES")).toBe("off");
});

test("a time zone this server's systemd can't schedule in falls back to UTC", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2", { USERCUE_UPDATE_TIMEZONE: "Europe/London" });
  expect(runScript(["units"], { STUB_ZONES_FAIL: "1" }, dir).code).toBe(0);
  expect(calls()).toContain("systemd-analyze calendar *-*-* 02:00:00 Europe/London");
  expect(readSetting(dir, "USERCUE_UPDATE_TIMEZONE")).toBe("UTC");
  const timer = readFileSync(join(systemdDir, "usercue-update.timer"), "utf8");
  expect(timer).toContain("OnCalendar=*-*-* 02:00:00 UTC");
  expect(readStatus(dir).schedule.timeZone).toBe("UTC");
  expect(readFileSync(join(dir, "logs", "update.log"), "utf8")).toContain(
    "This server's systemd can't schedule updates in Europe/London, so they now run on UTC.",
  );
});

test("hostile request files are deleted without being followed or used", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  const requests = join(dir, "control", "requests");
  const pwned = join(root, "pwned");
  symlinkSync("/etc/hostname", join(requests, "schedule"));
  writeFileSync(join(requests, "update"), `version=$(touch ${pwned})\n`);
  writeFileSync(join(requests, "other"), "x");
  mkdirSync(join(requests, "folder"));
  runScript(["requests"], {}, dir);
  expect(readdirSync(requests)).toEqual([]);
  expect(existsSync(pwned)).toBe(false);
  expect(existsSync("/etc/hostname")).toBe(true);
  expect(readSetting(dir, "USERCUE_UPDATE_WINDOW")).toBe("02:00-03:00");
  for (const body of [
    "enabled=true\nstart=02:00\nend=03:00\ntimezone=../../etc/passwd\n",
    "enabled=true\nstart=02:00\nend=03:00\ntimezone=Mars/Base\n",
    "enabled=true\nstart=02:00\nend=02:00\ntimezone=UTC\n",
    "enabled=true\nstart=02:00\nend=15:00\ntimezone=UTC\n",
    "enabled=yes\nstart=02:00\nend=03:00\ntimezone=UTC\n",
    "enabled=true\nstart=2:00\nend=03:00\ntimezone=UTC\n",
    "enabled=true\nstart=02:00\nend=03:00\ntimezone=UTC\nextra=1\n",
    `enabled=true\nstart=04:00\nend=05:00\ntimezone=UTC\n${"x".repeat(2000)}\n`,
  ]) {
    writeRequest(dir, "schedule", body);
    runScript(["requests"], {}, dir);
    expect(readdirSync(requests)).toEqual([]);
    expect(readSetting(dir, "USERCUE_UPDATE_WINDOW")).toBe("02:00-03:00");
    expect(readSetting(dir, "USERCUE_UPDATE_TIMEZONE")).toBe("UTC");
    expect(readSetting(dir, "USERCUE_AUTO_UPDATES")).toBe("off");
  }
});

test("requests leave the app's half-written files alone", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  writeRequest(dir, ".abc.tmp", "enabled=true\n");
  runScript(["requests"], {}, dir);
  expect(readdirSync(join(dir, "control", "requests"))).toEqual([".abc.tmp"]);
});

test("units writes the compose file for the control folder and lists it in COMPOSE_FILE", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["units"], {}, dir).code).toBe(0);
  const compose = readFileSync(join(dir, "docker-compose.updates.yml"), "utf8");
  expect(compose).toContain("./control/status:/control/status:ro");
  expect(compose).toContain("./control/requests:/control/requests");
  expect(compose).toContain("USERCUE_CONTROL_DIR: /control");
  expect(readSetting(dir, "COMPOSE_FILE")).toBe("docker-compose.yml:docker-compose.updates.yml");
  expect(readFileSync(join(systemdDir, "usercue-update-request.path"), "utf8")).toContain(
    `PathExistsGlob=${dir}/control/requests/[a-z]*`,
  );
  expect(readFileSync(join(systemdDir, "usercue-update.service"), "utf8")).toContain(
    `ExecStart=${script.replace(/^.*\/scripts\//, `${dir}/scripts/`)} run --scheduled`,
  );
  expect(readFileSync(join(systemdDir, "usercue-update-check.timer"), "utf8")).toContain(
    "RandomizedDelaySec=6h",
  );
  expect(calls()).toContain("systemctl daemon-reload");
  expect(calls()).toContain(
    "systemctl enable --now usercue-update-check.timer usercue-update-request.path",
  );
  expect(calls()).toContain("systemctl disable --now usercue-update.timer");
  expect(readStatus(dir).running).toBe("v1.4.2");
});

test("units links the admin command once the release has it, and leaves other files alone", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  const link = join(binDir, "usercue");
  rmSync(link, { force: true });
  expect(runScript(["units"], {}, dir).code).toBe(0);
  expect(existsSync(link)).toBe(false);
  writeFileSync(join(dir, "usercue"), "#!/bin/sh\n");
  expect(runScript(["units"], {}, dir).code).toBe(0);
  expect(readlinkSync(link)).toBe(join(dir, "usercue"));
  rmSync(link);
  writeFileSync(link, "mine");
  expect(runScript(["units"], {}, dir).code).toBe(0);
  expect(readFileSync(link, "utf8")).toBe("mine");
  rmSync(link);
});

test("units keeps the HTTPS override in COMPOSE_FILE", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  writeFileSync(join(dir, "docker-compose.override.yml"), "services: {}\n");
  runScript(["units"], {}, dir);
  expect(readSetting(dir, "COMPOSE_FILE")).toBe(
    "docker-compose.yml:docker-compose.override.yml:docker-compose.updates.yml",
  );
});

test("units keeps a person's own Compose override files, after the installer's", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  for (const name of [
    "docker-compose.override.yml",
    "compose.override.yml",
    "compose.override.yaml",
    "docker-compose.override.yaml",
  ]) {
    writeFileSync(join(dir, name), "services: {}\n");
  }
  runScript(["units"], {}, dir);
  expect(readSetting(dir, "COMPOSE_FILE")).toBe(
    "docker-compose.yml:docker-compose.override.yml:compose.override.yml:compose.override.yaml:docker-compose.override.yaml:docker-compose.updates.yml",
  );
});

test("units does nothing on a server without systemd", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  const result = runScript(["units"], { USERCUE_SYSTEMD_RUNTIME: join(root, "missing") }, dir);
  expect(result.code).toBe(6);
  expect(calls()).not.toContain("systemctl");
  expect(existsSync(join(dir, "docker-compose.updates.yml"))).toBe(false);
});

test("units refuses an install folder systemd can't name safely", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  const odd = join(root, "odd folder");
  Bun.spawnSync(["mv", dir, odd]);
  expect(runScript(["units"], {}, odd).code).toBe(65);
  expect(calls()).not.toContain("systemctl");
});

test("a successful update refreshes installed units from the new release", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["units"], {}, dir);
  writeFileSync(callLog, "");
  expect(runScript(["run"], {}, dir).code).toBe(0);
  expect(calls()).toMatch(/up -d --pull never[\s\S]*systemctl daemon-reload/);
});

test("check fills in the default window for installs that never chose one", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2", {
    USERCUE_AUTO_UPDATES: "",
    USERCUE_UPDATE_WINDOW: "",
    USERCUE_UPDATE_TIMEZONE: "",
  });
  runScript(["check"], {}, dir);
  expect(readStatus(dir).schedule).toMatchObject({
    enabled: false,
    start: "02:00",
    end: "03:00",
    timeZone: "UTC",
  });
});

test("an update stopped by an error after UserCue was stopped starts it again", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["run"], { STUB_FAIL_ON: "compose stop app" }, dir).code).toBe(12);
  expect(readStatus(dir)).toMatchObject({
    state: "idle",
    step: null,
    last: { result: "interrupted", from: "v1.4.2", to: "v1.4.3" },
  });
  expect(calls()).toMatch(/compose stop app[\s\S]*compose up -d --pull never app/);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.2");
});

test("a run killed while downloading is cleared by the next task without stopping UserCue", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["run"], { STUB_KILL_ON: "pull " }, dir);
  expect(readStatus(dir)).toMatchObject({ state: "updating", step: "downloading" });
  expect(runScript(["check"], {}, dir).code).toBe(0);
  expect(readStatus(dir)).toMatchObject({
    state: "idle",
    step: null,
    last: { result: "interrupted", to: "v1.4.3" },
  });
  expect(calls()).not.toContain("compose stop app");
});

test("a run killed after the switch is rolled back by the next task", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["run"], { STUB_KILL_ON: "compose up -d --pull never --remove-orphans" }, dir);
  expect(readStatus(dir)).toMatchObject({ state: "updating", step: "starting" });
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.3");
  expect(runScript(["check"], {}, dir).code).toBe(0);
  expect(readStatus(dir)).toMatchObject({
    state: "idle",
    step: null,
    last: { result: "rolled_back", from: "v1.4.2", to: "v1.4.3" },
  });
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.2");
  expect(calls()).toContain("pg_restore");
});

test("after a restart in the middle of an update, recover starts UserCue again", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["run"], { STUB_KILL_ON: "compose stop app" }, dir);
  expect(readStatus(dir)).toMatchObject({ state: "updating", step: "backing_up" });
  writeFileSync(callLog, "");
  expect(runScript(["recover"], {}, dir).code).toBe(0);
  expect(readStatus(dir)).toMatchObject({
    state: "idle",
    step: null,
    last: { result: "interrupted", from: "v1.4.2", to: "v1.4.3" },
  });
  expect(calls()).toContain("compose up -d --pull never app");
  expect(backupNames(dir)).toHaveLength(0);
  const before = readFileSync(join(dir, "control", "status", "status.json"), "utf8");
  writeFileSync(callLog, "");
  expect(runScript(["recover"], {}, dir).code).toBe(0);
  expect(readFileSync(join(dir, "control", "status", "status.json"), "utf8")).toBe(before);
  expect(readStatus(dir).running).toBe("v1.4.2");
  expect(calls()).not.toContain("docker");
});

test("a run hung up or interrupted during the backup starts UserCue again itself", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  for (const signal of ["HUP", "INT"]) {
    const dir = makeInstall("v1.4.2");
    writeFileSync(callLog, "");
    const result = runScript(
      ["run"],
      { STUB_SIGNAL_ON: "compose stop app", STUB_SIGNAL: signal },
      dir,
    );
    expect(result.code).toBe(12);
    expect(readStatus(dir)).toMatchObject({
      state: "idle",
      last: { result: "interrupted", to: "v1.4.3" },
    });
    expect(calls()).toMatch(/compose stop app[\s\S]*compose up -d --pull never app/);
  }
});

test("a run stopped with TERM leaves recovery to the next task", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  const result = runScript(
    ["run"],
    { STUB_SIGNAL_ON: "compose stop app", STUB_SIGNAL: "TERM" },
    dir,
  );
  expect(result.code).toBe(143);
  expect(readStatus(dir)).toMatchObject({ state: "updating", step: "backing_up" });
  expect(runScript(["recover"], {}, dir).code).toBe(0);
  expect(readStatus(dir)).toMatchObject({ state: "idle", last: { result: "interrupted" } });
});

test("a rollback waits for the database to accept connections first", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["run"], { STUB_KILL_ON: "compose up -d --pull never --remove-orphans" }, dir);
  writeFileSync(callLog, "");
  expect(runScript(["recover"], { STUB_PG_STARTING: "3" }, dir).code).toBe(0);
  expect(readStatus(dir).last).toMatchObject({ result: "rolled_back" });
  const log = calls();
  expect(log.match(/pg_isready/g)).toHaveLength(4);
  expect(log.lastIndexOf("pg_isready")).toBeLessThan(log.indexOf("dropdb"));
});

test("units sets up recovery at boot without starting it now", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["units"], {}, dir).code).toBe(0);
  const unit = readFileSync(join(systemdDir, "usercue-update-recover.service"), "utf8");
  expect(unit).toContain("After=docker.service");
  expect(unit).toContain("Requires=docker.service");
  expect(unit).toContain(
    `ExecStart=${script.replace(/^.*\/scripts\//, `${dir}/scripts/`)} recover`,
  );
  expect(unit).toContain("WantedBy=multi-user.target");
  expect(calls()).toContain("systemctl enable usercue-update-recover.service");
  expect(calls()).not.toContain("--now usercue-update-recover");
});

test("if the running image can't be kept for a rollback, nothing is changed", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["run"], { STUB_FAIL_ON: "tag sha256:abc123" }, dir).code).toBe(12);
  expect(readStatus(dir).last).toMatchObject({ result: "backup_failed", to: "v1.4.3" });
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.2");
  expect(calls()).not.toContain("--remove-orphans");
});

test("a successful update removes release images that no backup needs", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  const old = join(dir, "backups", "20261201T020000Z-v1.4.1");
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, "meta"), `version=v1.4.1\nimage=${registry}:v1.4.1\n`);
  const images = ["v1.3.9", "v1.4.0", "v1.4.1", "v1.4.2", "v1.4.3", "v1.5.0-rc.1"]
    .map((tag) => `${registry}:${tag}`)
    .join(" ");
  expect(runScript(["run"], { STUB_IMAGES: images }, dir).code).toBe(0);
  const removed = calls()
    .split("\n")
    .filter((line) => line.startsWith(`docker image rm ${registry}:`))
    .map((line) => line.slice(`docker image rm ${registry}:`.length));
  expect(removed.sort()).toEqual(["v1.3.9", "v1.4.0"]);
});

test("a rollback puts the old settings back before its uploads, and backups never download", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  const result = runScript(
    ["run", "--to", "v1.4.3"],
    { STUB_BROKEN: "v1.4.3", USERCUE_HEALTH_TIMEOUT: "2" },
    dir,
  );
  expect(result.code).toBe(10);
  expect(readFileSync(join(dir, "env-during-uploads"), "utf8")).toContain("USERCUE_VERSION=v1.4.2");
  const runs = calls()
    .split("\n")
    .filter((line) => line.startsWith("docker compose run "));
  expect(runs.length).toBeGreaterThanOrEqual(3);
  for (const line of runs) expect(line).toEndWith("[pull=never]");
});

test("a restore drops the database even if something is still connected", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["run", "--to", "v1.4.3"], { STUB_BROKEN: "v1.4.3", USERCUE_HEALTH_TIMEOUT: "2" }, dir);
  expect(calls()).toContain("dropdb -U usercue --if-exists --force usercue");
});

test("a restore downloads the backup's release image if it was removed", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  expect(runScript(["run", "--to", "v1.4.3"], {}, dir).code).toBe(0);
  expect(calls()).not.toContain(`pull -q ${registry}:v1.4.2`);
  expect(runScript(["restore"], { STUB_FAIL_ON: "image inspect" }, dir).code).toBe(0);
  expect(calls()).toContain(`docker pull -q ${registry}:v1.4.2`);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.2");
});

test("a request's size is measured by what is read, not by an earlier look at the file", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  stub("stat", 'case "$*" in *%s*) echo 10 ;; *) exec /usr/bin/stat "$@" ;; esac');
  try {
    writeRequest(
      dir,
      "schedule",
      `enabled=true\nstart=04:00\nend=05:00\ntimezone=UTC\n${"\n".repeat(2000)}`,
    );
    runScript(["requests"], {}, dir);
    expect(readSetting(dir, "USERCUE_UPDATE_WINDOW")).toBe("02:00-03:00");
  } finally {
    rmSync(join(bin, "stat"));
  }
});

const scheduleId = "3f1c2b9e-1d4a-4c55-9a8e-2b7d6c5e4f30";

test("the status says whether a schedule request was applied or refused", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  writeRequest(
    dir,
    "schedule",
    `id=${scheduleId}\nenabled=true\nstart=04:00\nend=05:00\ntimezone=UTC\n`,
  );
  runScript(["requests"], {}, dir);
  expect(readStatus(dir).scheduleRequest).toEqual({ id: scheduleId, result: "applied" });
  const other = scheduleId.replace("3f1c", "9a9a");
  writeRequest(
    dir,
    "schedule",
    `id=${other}\nenabled=true\nstart=04:00\nend=05:00\ntimezone=Mars/Base\n`,
  );
  runScript(["requests"], {}, dir);
  expect(readStatus(dir).scheduleRequest).toEqual({ id: other, result: "refused" });
  writeRequest(
    dir,
    "schedule",
    `id=${scheduleId}\nenabled=true\nstart=06:00\nend=07:00\ntimezone=UTC\n`,
  );
  runScript(["requests"], { STUB_CALENDAR_FAIL: "1" }, dir);
  expect(readStatus(dir).scheduleRequest).toEqual({ id: scheduleId, result: "refused" });
  expect(readSetting(dir, "USERCUE_UPDATE_WINDOW")).toBe("04:00-05:00");
});

test("a schedule request with an older name for a zone uses the current name", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  writeFileSync(join(zoneinfo, "tzdata.zi"), "Z Europe/London 0 - GMT\nL Europe/London GB\n");
  try {
    writeRequest(
      dir,
      "schedule",
      `id=${scheduleId}\nenabled=true\nstart=04:00\nend=05:00\ntimezone=GB\n`,
    );
    runScript(["requests"], {}, dir);
    expect(readSetting(dir, "USERCUE_UPDATE_TIMEZONE")).toBe("Europe/London");
    expect(readStatus(dir).scheduleRequest).toEqual({ id: scheduleId, result: "applied" });
  } finally {
    rmSync(join(zoneinfo, "tzdata.zi"));
  }
});

test("a schedule saved while an update runs waits for the next run, and junk is still removed", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  writeRequest(dir, "update", "version=v1.4.3\n");
  runScript(["requests"], { STUB_SCHEDULE_DURING_PULL: "1" }, dir);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.3");
  expect(readdirSync(join(dir, "control", "requests"))).toEqual(["schedule"]);
  runScript(["requests"], {}, dir);
  expect(readSetting(dir, "USERCUE_UPDATE_WINDOW")).toBe("04:00-05:00");
});

test("an update request shows as started before the release check", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["check"], {}, dir);
  rmSync(join(dir, "status-during-check.json"), { force: true });
  writeRequest(dir, "update", "version=v1.4.3\n");
  runScript(["requests"], {}, dir);
  expect(JSON.parse(readFileSync(join(dir, "status-during-check.json"), "utf8"))).toMatchObject({
    state: "updating",
    step: "downloading",
  });
});

test("an update request for a release that is no longer the newest still installs it", () => {
  makeUpstream(["v1.4.2", "v1.4.3", "v1.4.4"]);
  const dir = makeInstall("v1.4.2");
  writeRequest(dir, "update", "version=v1.4.3\n");
  runScript(["requests"], {}, dir);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.3");
});

test("an update request can't cross a major version or reach an install that doesn't follow releases", () => {
  makeUpstream(["v1.4.2", "v1.4.3", "v2.0.0"]);
  const dir = makeInstall("v1.4.2");
  writeRequest(dir, "update", "version=v2.0.0\n");
  runScript(["requests"], {}, dir);
  expect(readSetting(dir, "USERCUE_VERSION")).toBe("v1.4.2");
  expect(readStatus(dir)).toMatchObject({ state: "idle", step: null });
  const custom = makeInstall("v1.4.2", { USERCUE_IMAGE: "example.test/usercue:custom" });
  writeRequest(custom, "update", "version=v1.4.3\n");
  runScript(["requests"], {}, custom);
  expect(readSetting(custom, "USERCUE_VERSION")).toBe("v1.4.2");
  expect(calls()).not.toContain("pull");
});

test("when GitHub can't be reached, the status keeps the last successful check", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  runScript(["check"], {}, dir);
  const first = readStatus(dir);
  expect(first.latest?.version).toBe("v1.4.3");
  Bun.sleepSync(1100);
  renameSync(upstream, `${upstream}.away`);
  try {
    runScript(["check"], {}, dir);
  } finally {
    renameSync(`${upstream}.away`, upstream);
  }
  const second = readStatus(dir);
  expect(second.checkedAt).toBe(first.checkedAt);
  expect(second.latest?.version).toBe("v1.4.3");
});

test("an install that has never reached GitHub says so", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  renameSync(upstream, `${upstream}.away`);
  try {
    runScript(["check"], {}, dir);
  } finally {
    renameSync(`${upstream}.away`, upstream);
  }
  expect(readStatus(dir)).toMatchObject({ checkedAt: null, running: "v1.4.2", latest: null });
});

test("a check request looks for new releases now and reports against its id", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  runScript(["check"], {}, dir);
  expect(readStatus(dir)).toMatchObject({ latest: null, checkRequest: null });
  makeUpstream(["v1.4.2", "v1.4.3"]);
  writeRequest(dir, "check", `id=${checkId}\n`);
  expect(runScript(["requests"], {}, dir).code).toBe(0);
  expect(readStatus(dir)).toMatchObject({
    latest: { version: "v1.4.3" },
    checkRequest: { id: checkId, result: "checked" },
  });
  expect(readdirSync(join(dir, "control", "requests"))).toEqual([]);
  expect(calls()).not.toContain("pull");
});

test("a check request that can't reach GitHub is reported as failed", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  writeRequest(dir, "check", `id=${checkId}\n`);
  renameSync(upstream, `${upstream}.away`);
  try {
    runScript(["requests"], {}, dir);
  } finally {
    renameSync(`${upstream}.away`, upstream);
  }
  expect(readStatus(dir).checkRequest).toEqual({ id: checkId, result: "failed" });
});

test("a check request that isn't understood still checks but isn't reported", () => {
  makeUpstream(["v1.4.2"]);
  const dir = makeInstall("v1.4.2");
  const pwned = join(dir, "pwned");
  writeRequest(dir, "check", `id=$(touch ${pwned})\n`);
  runScript(["requests"], {}, dir);
  expect(readStatus(dir).checkRequest).toBeNull();
  expect(existsSync(pwned)).toBe(false);
  expect(readdirSync(join(dir, "control", "requests"))).toEqual([]);
});

test("a check asked for while an update runs waits for the next run", () => {
  makeUpstream(["v1.4.2", "v1.4.3"]);
  const dir = makeInstall("v1.4.2");
  writeRequest(dir, "update", "version=v1.4.3\n");
  runScript(["requests"], { STUB_CHECK_DURING_PULL: "1" }, dir);
  expect(readdirSync(join(dir, "control", "requests"))).toEqual(["check"]);
  runScript(["requests"], {}, dir);
  expect(readStatus(dir).checkRequest).toEqual({ id: checkId, result: "checked" });
});
