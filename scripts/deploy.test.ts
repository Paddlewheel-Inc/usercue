import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const installer = resolve(import.meta.dir, "../deploy.sh");
const root = mkdtempSync(join(tmpdir(), "usercue-deploy-"));
const bin = join(root, "bin");
const upstream = join(root, "upstream");
const official = "https://github.com/Paddlewheel-Inc/usercue.git";
const env = {
  ...process.env,
  PATH: `${bin}:${process.env.PATH}`,
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: `url.file://${upstream}.insteadOf`,
  GIT_CONFIG_VALUE_0: official,
  USERCUE_REPO: official,
  USERCUE_BRANCH: "",
  USERCUE_IMAGE: "",
  USERCUE_DOMAIN: "",
  USERCUE_TLS_KEY_EXCHANGE: "",
  USERCUE_PORT: "",
};

function git(...args: string[]) {
  const result = Bun.spawnSync(["git", "-C", upstream, ...args]);
  if (result.exitCode) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

function stub(name: string, script: string) {
  const path = join(bin, name);
  writeFileSync(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, 0o755);
}

function install(name: string, args: string[] = [], overrides = {}) {
  const dir = join(root, name);
  const log = join(root, name + ".log");
  writeFileSync(log, "");
  const result = Bun.spawnSync(["bash", installer, "--dir", dir, "--yes", ...args], {
    env: { ...env, COMMAND_LOG: log, ...overrides },
  });
  return {
    code: result.exitCode,
    log: readFileSync(log, "utf8"),
    error: result.stderr.toString(),
    setting: (key: string) =>
      readFileSync(join(dir, ".env"), "utf8")
        .split("\n")
        .find((l) => l.startsWith(key + "="))
        ?.slice(key.length + 1),
  };
}

beforeAll(() => {
  mkdirSync(bin);
  mkdirSync(upstream);
  git("init", "-q", "-b", "main");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.test",
    "commit",
    "--allow-empty",
    "-qm",
    "release",
  );
  git("tag", "v1.3.7");
  git("branch", "preview");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.test",
    "commit",
    "--allow-empty",
    "-qm",
    "main",
  );
  stub("id", "echo 0");
  stub("systemctl", "exit 0");
  stub("ufw", "exit 0");
  stub("getent", "echo '192.0.2.10 STREAM feedback.example.test'");
  stub("sleep", "exit 0");
  stub(
    "docker",
    'echo "docker $*" >> "$COMMAND_LOG"; if [ "$*" = "compose version --short" ]; then echo 2.30.0; fi',
  );
  stub(
    "curl",
    `echo "curl $*" >> "$COMMAND_LOG"
case "$*" in
  *ifconfig.me*) echo 192.0.2.10 ;;
  */api/version*) printf '{"version":"1.3.7","revision":"%s"}' "\${FIXTURE_REVISION:-$(git rev-parse HEAD)}" ;;
  *) exit 1 ;;
esac`,
  );
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

test("default install uses the published image; a branch build survives a plain rerun", () => {
  const first = install("branch");
  expect(first.code).toBe(0);
  expect(first.setting("USERCUE_IMAGE")).toBe("ghcr.io/paddlewheel-inc/usercue:latest");
  const secret = first.setting("SECRET_KEY");
  const branch = install("branch", ["--branch", "preview"]);
  const revision = git("rev-parse", "preview");
  expect(branch.code).toBe(0);
  expect(branch.log).toContain("docker build --build-arg SOURCE_REVISION=" + revision);
  expect(branch.setting("USERCUE_IMAGE")).toBe("usercue-local:" + revision);
  expect(branch.setting("USERCUE_PULL_POLICY")).toBe("never");
  const rerun = install("branch");
  expect(rerun.setting("USERCUE_DEPLOY_REF")).toBe("preview");
  expect(rerun.setting("SECRET_KEY")).toBe(secret);
  expect(rerun.log).toContain("docker compose up -d --pull never");
  expect(rerun.code).toBe(0);
  expect(install("branch", ["--branch", "v1.3.7"]).setting("USERCUE_IMAGE")).toBe(
    "ghcr.io/paddlewheel-inc/usercue:v1.3.7",
  );
});

test("a release tag selects its image, verifies TLS, and rejects a different revision", () => {
  const result = install("https", ["--branch", "v1.3.7", "--domain", "feedback.example.test"]);
  expect(result.code).toBe(0);
  expect(result.setting("USERCUE_IMAGE")).toBe("ghcr.io/paddlewheel-inc/usercue:v1.3.7");
  expect(result.log).toContain(
    "--resolve feedback.example.test:443:127.0.0.1 https://feedback.example.test/api/version",
  );
  const compose = readFileSync(join(root, "https", "docker-compose.override.yml"), "utf8");
  for (const port of ["80:80", "443:443", "443:443/udp"])
    expect(compose).toContain('"' + port + '"');
  const stale = install("https", [], { FIXTURE_REVISION: "wrong" });
  expect(stale.code).not.toBe(0);
  expect(stale.log).toContain("logs --tail 60 caddy");
});

test("hybrid-only HTTPS persists across upgrades until the operator switches back", () => {
  const flag = "--tls-key-exchange";
  expect(install("bad-mode", [flag, "unknown"]).code).not.toBe(0);
  expect(install("no-domain", [flag, "hybrid-only"]).code).not.toBe(0);
  const result = install("hybrid", ["--domain", "feedback.example.test", flag, "hybrid-only"]);
  expect(result.code).toBe(0);
  expect(result.setting("USERCUE_TLS_KEY_EXCHANGE")).toBe("hybrid-only");
  const config = () => readFileSync(join(root, "hybrid", "Caddyfile"), "utf8");
  expect(config()).toContain("protocols tls1.3");
  expect(config()).toContain("curves x25519mlkem768");
  expect(install("hybrid").log).toContain("--tlsv1.3 --curves X25519MLKEM768");
  expect(install("hybrid", [flag, "auto"]).code).toBe(0);
  expect(config()).not.toContain("curves");
});

test("a custom image remains selected when the installer runs again", () => {
  const image = "registry.example.test/team/usercue:custom";
  expect(install("custom", ["--branch", "main"], { USERCUE_IMAGE: image }).code).toBe(0);
  const next = install("custom");
  expect(next.code).toBe(0);
  expect(next.setting("USERCUE_IMAGE")).toBe(image);
  expect(next.log).toContain("docker compose pull postgres app");
});
