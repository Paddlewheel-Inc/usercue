import { afterAll, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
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
const lock = join(root, "update.lock");
const callLog = join(root, "calls.log");
const official = "https://github.com/Paddlewheel-Inc/usercue.git";
const registry = "ghcr.io/paddlewheel-inc/usercue";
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
      USERCUE_SYSTEMD_DIR: systemdDir,
      USERCUE_SYSTEMD_RUNTIME: systemdRuntime,
      USERCUE_ZONEINFO: zoneinfo,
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
  const holder = Bun.spawn(["flock", lock, "sleep", "30"]);
  for (let i = 0; i < 100; i++) {
    if (Bun.spawnSync(["flock", "-n", lock, "true"]).exitCode !== 0) break;
    Bun.sleepSync(20);
  }
  return { release: () => holder.kill() };
}

mkdirSync(bin);
mkdirSync(systemdDir);
mkdirSync(systemdRuntime);
mkdirSync(join(zoneinfo, "Europe"), { recursive: true });
writeFileSync(join(zoneinfo, "UTC"), "");
writeFileSync(join(zoneinfo, "Europe", "London"), "");
stub("sleep", "exit 0");
stub("systemctl", 'echo "systemctl $*" >> "$COMMAND_LOG"');
stub(
  "systemd-analyze",
  'echo "systemd-analyze $*" >> "$COMMAND_LOG"; [ -z "${STUB_CALENDAR_FAIL:-}" ]',
);
stub(
  "df",
  `echo "df $*" >> "$COMMAND_LOG"
echo "Filesystem 1024-blocks Used Available Capacity Mounted on"
echo "/dev/fixture 100000000 1 \${STUB_FREE_KB:-100000000} 1% /"`,
);
stub(
  "docker",
  `echo "docker $*" >> "$COMMAND_LOG"
case "$*" in
  "pull "*) [ -z "\${STUB_PULL_FAIL:-}" ] ;;
  *"psql"*) echo "\${STUB_DB_BYTES:-1000000}" ;;
  *"--entrypoint du app"*) printf '%s\\t/data\\n' "\${STUB_UPLOADS_KB:-100}" ;;
  *"pg_dump"*) echo DUMP ;;
  *"--entrypoint tar app -C /data -cf -"*) echo TAR ;;
  *"pg_restore"*|*"--entrypoint sh app"*) cat > /dev/null ;;
  "compose ps -q app") echo cid123 ;;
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
