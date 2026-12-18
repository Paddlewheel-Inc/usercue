import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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
  USERCUE_REGISTRY: "",
  USERCUE_BRANCH: "",
  USERCUE_IMAGE: "",
  USERCUE_DOMAIN: "",
  USERCUE_TLS_KEY_EXCHANGE: "",
  USERCUE_PORT: "",
  PUBLIC_URL: "",
  USERCUE_REBOOT_FLAG: join(root, "no-restart-needed"),
  USERCUE_BIN_DIR: join(root, "usr-local-bin"),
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
    output: result.stdout.toString(),
    error: result.stderr.toString(),
    setting: (key: string) =>
      readFileSync(join(dir, ".env"), "utf8")
        .split("\n")
        .find((l) => l.startsWith(key + "="))
        ?.slice(key.length + 1),
  };
}

async function drive(
  name: string,
  keys: string[],
  args: string[] = [],
  overrides: Record<string, string> = {},
) {
  const dir = join(root, name);
  const log = join(root, `${name}.log`);
  writeFileSync(log, "");
  const command = ["bash", installer, "--dir", dir, ...args].map((part) => `'${part}'`).join(" ");
  const child = Bun.spawn(["script", "-qefc", command, "/dev/null"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...env, COMMAND_LOG: log, TERM: "xterm-256color", LANG: "C.UTF-8", ...overrides },
  });
  for (const key of keys) {
    await Bun.sleep(400);
    child.stdin.write(key);
    child.stdin.flush();
  }
  await Bun.sleep(400);
  child.stdin.end();
  const screen = await new Response(child.stdout).text();
  const code = await child.exited;
  const setting = (key: string) =>
    readFileSync(join(dir, ".env"), "utf8")
      .split("\n")
      .find((line) => line.startsWith(`${key}=`))
      ?.slice(key.length + 1);
  const text = screen.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");
  return { code, screen, text, log: readFileSync(log, "utf8"), dir, setting };
}

const registry = "ghcr.io/paddlewheel-inc/usercue";

const updateScript = `#!/bin/sh
echo "usercue-update.sh $*" >> "$COMMAND_LOG"
case "$1" in
  run)
    [ -n "$STUB_READ_STDIN" ] && cat > /dev/null
    git -C "$USERCUE_DIR" fetch -q --depth 1 origin "refs/tags/$3:refs/tags/$3" &&
      git -C "$USERCUE_DIR" checkout -q --detach --force "$3" || exit 3
    sed -i -e "s|^USERCUE_IMAGE=.*|USERCUE_IMAGE=${registry}:$3|" \\
      -e "s|^USERCUE_MANAGED_IMAGE=.*|USERCUE_MANAGED_IMAGE=${registry}:$3|" \\
      -e "s|^USERCUE_PULL_POLICY=.*|USERCUE_PULL_POLICY=always|" \\
      -e "/^USERCUE_VERSION=/d" "$USERCUE_DIR/.env"
    echo "USERCUE_VERSION=$3" >> "$USERCUE_DIR/.env"
    [ -z "\${STUB_LAST_RESULT:-}" ] ||
      printf 'LAST_RESULT=%s\nLAST_AT=%s\n' "$STUB_LAST_RESULT" "$(date +%s%N)" >> "$USERCUE_DIR/.update-state"
    exit "\${STUB_RUN_EXIT:-0}" ;;
  restore)
    [ -z "\${STUB_LAST_RESULT:-}" ] ||
      printf 'LAST_RESULT=%s\nLAST_AT=%s\n' "$STUB_LAST_RESULT" "$(date +%s%N)" >> "$USERCUE_DIR/.update-state"
    exit "\${STUB_RESTORE_EXIT:-0}" ;;
  units)
    if [ -n "\${STUB_UNITS_ZONE:-}" ]; then
      sed -i "s|^USERCUE_UPDATE_TIMEZONE=.*|USERCUE_UPDATE_TIMEZONE=$STUB_UNITS_ZONE|" "$USERCUE_DIR/.env"
    fi
    exit "\${STUB_UNITS_EXIT:-0}" ;;
esac
`;

function commit(message: string) {
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.test",
    "commit",
    "--allow-empty",
    "-qm",
    message,
  );
}

function legacyInstall(name: string) {
  const dir = join(root, name);
  const clone = Bun.spawnSync(
    ["git", "clone", "-q", "--depth", "1", "--branch", "main", official, dir],
    {
      env,
    },
  );
  if (clone.exitCode) throw new Error(clone.stderr.toString());
  writeFileSync(
    join(dir, ".env"),
    [
      "PORT=3000",
      "PUBLIC_URL=http://192.0.2.10:3000",
      "COOKIE_SECURE=false",
      "POSTGRES_PASSWORD=old-password",
      "SECRET_KEY=old-secret",
      `USERCUE_IMAGE=${registry}:latest`,
      `USERCUE_MANAGED_IMAGE=${registry}:latest`,
      "USERCUE_DEPLOY_REF=",
      "USERCUE_TLS_KEY_EXCHANGE=auto",
      "USERCUE_PULL_POLICY=always",
      "",
    ].join("\n"),
  );
  return dir;
}

beforeAll(() => {
  mkdirSync(bin);
  mkdirSync(env.USERCUE_BIN_DIR);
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
  mkdirSync(join(upstream, "scripts"));
  writeFileSync(join(upstream, "scripts", "usercue-update.sh"), updateScript);
  chmodSync(join(upstream, "scripts", "usercue-update.sh"), 0o755);
  git("add", "scripts/usercue-update.sh");
  commit("updates");
  git("tag", "v1.4.2");
  commit("main");
  git("tag", "v1.5.0-rc.1");
  stub("id", "echo 0");
  stub("systemctl", "exit 0");
  stub("ufw", "exit 0");
  stub("getent", 'echo "${FIXTURE_RESOLVED:-192.0.2.10} STREAM feedback.example.test"');
  stub("timedatectl", "echo Europe/London");
  stub("sleep", "exit 0");
  stub(
    "ss",
    `for pair in $STUB_BUSY; do
  case "$*" in *":\${pair%%:*}") echo "LISTEN 0 511 0.0.0.0:\${pair%%:*} 0.0.0.0:* users:((\\"\${pair#*:}\\",pid=1,fd=6))" ;; esac
done`,
  );
  stub("nginx", 'echo "nginx $*" >> "$COMMAND_LOG"');
  stub("certbot", 'echo "certbot $*" >> "$COMMAND_LOG"');
  stub(
    "apt-get",
    `echo "apt-get frontend=$DEBIAN_FRONTEND $*" >> "$COMMAND_LOG"
case "$*" in
  *update) exit "\${STUB_APT_UPDATE_EXIT:-0}" ;;
  *--simulate*) [ -z "\${STUB_APT_PLAN_EXIT:-}" ] || exit "$STUB_APT_PLAN_EXIT"; i=0; while [ "$i" -lt "\${STUB_APT_UPGRADES:-0}" ]; do echo "Inst package$i [1.0] (1.1 stable)"; i=$((i + 1)); done ;;
  *upgrade*) exit "\${STUB_APT_UPGRADE_EXIT:-0}" ;;
esac`,
  );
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
  expect(first.setting("USERCUE_IMAGE")).toBe(`${registry}:v1.4.2`);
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
  expect(result.output).toContain("Automatic updates arrive with a newer release.");
  expect(result.log).not.toContain("usercue-update.sh");
  expect(result.setting("USERCUE_IMAGE")).toBe("ghcr.io/paddlewheel-inc/usercue:v1.3.7");
  expect(result.log).toContain(
    "--resolve feedback.example.test:443:127.0.0.1 https://feedback.example.test/api/version",
  );
  const compose = readFileSync(join(root, "https", "docker-compose.override.yml"), "utf8");
  for (const port of ["80:80", "443:443", "443:443/udp"])
    expect(compose).toContain('"' + port + '"');
  const pinned = [...compose.matchAll(/ipv4_address: (\S+)/g)].map((match) => match[1]);
  expect(pinned).toEqual(["172.31.240.3", "172.31.240.2"]);
  expect(result.setting("TRUSTED_PROXY_IPS")).toBe("172.31.240.2");
  const stale = install("https", [], { FIXTURE_REVISION: "wrong" });
  expect(stale.log).toContain("usercue-update.sh run --to v1.4.2 --allow-major");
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

function editEnv(name: string, edit: (env: string) => string) {
  const path = join(root, name, ".env");
  writeFileSync(path, edit(readFileSync(path, "utf8")));
}

test("an upgrade restores a missing public URL from the installed Caddy site", () => {
  const name = "old-caddy";
  const first = install(name, ["--domain", "feedback.example.test"]);
  expect(first.code).toBe(0);
  const secret = first.setting("SECRET_KEY");
  const password = first.setting("POSTGRES_PASSWORD");
  editEnv(name, (env) => env.replace(/^PUBLIC_URL=.*\n/m, ""));
  const next = install(name);
  expect(next.code).toBe(0);
  expect(next.setting("PUBLIC_URL")).toBe("https://feedback.example.test");
  expect(next.setting("SECRET_KEY")).toBe(secret);
  expect(next.setting("POSTGRES_PASSWORD")).toBe(password);
  expect(next.log).toContain("https://feedback.example.test/api/version");
  expect(next.log).not.toContain("ifconfig.me");
});

test("changing the listening port keeps an external HTTPS address and its cookies", () => {
  const name = "external-proxy";
  expect(install(name).code).toBe(0);
  editEnv(name, (env) =>
    env
      .replace(/^PUBLIC_URL=.*/m, "PUBLIC_URL=https://portal.example.test:8443")
      .replace("COOKIE_SECURE=false", "COOKIE_SECURE=true"),
  );
  const caddyfile = join(root, name, "Caddyfile");
  const config = "another.example.test {\n\trespond 200\n}\n";
  writeFileSync(caddyfile, config);
  const next = install(name, ["--port", "4200"]);
  expect(next.code).toBe(0);
  expect(next.setting("PUBLIC_URL")).toBe("https://portal.example.test:8443");
  expect(next.setting("COOKIE_SECURE")).toBe("true");
  expect(readFileSync(caddyfile, "utf8")).toBe(config);
  expect(next.log).toContain("http://127.0.0.1:4200/api/version");
  expect(next.log).not.toContain("ifconfig.me");
});

test("a direct HTTP address follows its port and a missing proxy address stays unset", () => {
  const name = "direct-port";
  expect(install(name, ["--port", "3100"]).code).toBe(0);
  const next = install(name, ["--port", "3200"]);
  expect(next.code).toBe(0);
  expect(next.setting("PUBLIC_URL")).toBe("http://192.0.2.10:3200");
  editEnv(name, (env) => env.replace(/^PUBLIC_URL=.*/m, "PUBLIC_URL="));
  const unconfigured = install(name);
  expect(unconfigured.code).toBe(0);
  expect(unconfigured.setting("PUBLIC_URL")).toBe("");
  expect(unconfigured.log).not.toContain("ifconfig.me");
  editEnv(name, (env) => env + "\nUSERCUE_DOMAIN=portal.example.test\n");
  expect(install(name).setting("PUBLIC_URL")).toBe("https://portal.example.test");
});

test("the interactive install asks for the address, port and updates, then shows a summary", async () => {
  const result = await drive("menu-address", ["\x1b[B", "\r", "\r", "\r", "\r"], [], {
    STUB_APT_UPGRADES: "2",
  });
  expect(result.screen).toContain("How will people reach UserCue?");
  expect(result.screen).toContain("At this server's address");
  expect(result.text).toContain("Yes, from 02:00 to 03:00");
  expect(result.text).toMatch(
    /Automatic updates[\s\S]*02:00 to 03:00 Europe\/London[\s\S]*Install/,
  );
  expect(result.text).not.toMatch(/[\u2013\u2014]/);
  expect(result.code).toBe(0);
  expect(result.setting("USERCUE_AUTO_UPDATES")).toBe("on");
  expect(result.setting("PUBLIC_URL")).toBe("http://192.0.2.10:3000");
  expect(result.text).toContain("✔ Started UserCue");
  expect(result.text).toMatch(/Server packages +Leave as they are/);
  expect(result.log).not.toContain("apt-get");
  expect(result.text).toMatch(
    /╭─+╮\s+│ +│\s+│ +UserCue is running\. +│\s+│ +http:\/\/192\.0\.2\.10:3000 +│\s+│ +│\s+╰─+╯/,
  );
});

test("a terminal without UTF-8 draws the steps and the summary with plain characters", async () => {
  const result = await drive("menu-ascii", ["\x1b[B", "\r", "\r", "\r", "\r"], [], {
    LANG: "C",
    LC_ALL: "C",
  });
  expect(result.code).toBe(0);
  expect(result.text).toContain("* Checking Docker");
  expect(result.text).toContain("| OK Started UserCue");
  expect(result.text).toMatch(/\+-+\+\s+\| +\|\s+\| +UserCue is running\. +\|/);
  expect(result.text).not.toMatch(/[^\x00-\x7f]/);
});

test("Advanced can upgrade the server's packages", async () => {
  const result = await drive(
    "menu-upgrade",
    ["\x1b[B", "\r", "\r", "\r", "\x1b[B", "\x1b[B", "\r", "\x1b[B", "\r", "\x1b[A", "\r", "\r"],
    [],
    { STUB_APT_UPGRADES: "2" },
  );
  expect(result.code).toBe(0);
  expect(result.text).toMatch(/Server packages +Upgrade with apt-get/);
  expect(result.text).toContain("✔ Upgraded 2 packages");
}, 20_000);

test("choosing a domain asks for it, rejects a bad one and sets up HTTPS", async () => {
  const result = await drive("menu-domain", [
    "\r",
    "not a domain\r",
    "feedback.example.test\r",
    "\r",
    "\r",
  ]);
  expect(result.screen).toContain("Use a hostname, like feedback.example.com.");
  expect(result.code).toBe(0);
  expect(result.setting("PUBLIC_URL")).toBe("https://feedback.example.test");
  expect(existsSync(join(result.dir, "Caddyfile"))).toBe(true);
});

const behindProxy =
  "# Generated by install.sh - UserCue answers on this machine only, behind your own web server.";

test("--behind-proxy answers on localhost for the web server that holds port 80, and a re-run keeps it", () => {
  const busy = { STUB_BUSY: "80:nginx 443:nginx" };
  const first = install("proxy", ["--behind-proxy", "--domain", "feedback.example.test"], busy);
  expect(first.code).toBe(0);
  expect(first.setting("PUBLIC_URL")).toBe("https://feedback.example.test");
  expect(first.setting("COOKIE_SECURE")).toBe("true");
  expect(first.setting("TRUSTED_PROXY_IPS")).toBe("172.31.241.1");
  expect(first.setting("USERCUE_PROXY_HOST")).toBe("feedback.example.test");
  const compose = readFileSync(join(root, "proxy", "docker-compose.override.yml"), "utf8");
  expect(compose.split("\n")[0]).toBe(behindProxy);
  expect(compose).toContain('"127.0.0.1:${PORT:-3000}:${PORT:-3000}"');
  expect(compose).toContain("subnet: 172.31.241.0/28");
  expect(compose).toContain("gateway: 172.31.241.1");
  expect(existsSync(join(root, "proxy", "Caddyfile"))).toBe(false);
  expect(first.log).not.toMatch(/docker compose pull.*caddy/);
  expect(first.log).toContain("http://127.0.0.1:3000/api/version");
  expect(first.output).toContain("server_name feedback.example.test;");
  expect(first.output).toContain("proxy_pass http://127.0.0.1:3000;");

  const rerun = install("proxy", [], busy);
  expect(rerun.code).toBe(0);
  expect(rerun.setting("PUBLIC_URL")).toBe("https://feedback.example.test");
  expect(rerun.setting("TRUSTED_PROXY_IPS")).toBe("172.31.241.1");
  expect(readFileSync(join(root, "proxy", "docker-compose.override.yml"), "utf8")).toContain(
    behindProxy,
  );

  const https = install("proxy", ["--domain", "feedback.example.test"]);
  expect(https.code).toBe(0);
  expect(https.setting("USERCUE_PROXY_HOST")).toBe("");
  expect(https.setting("TRUSTED_PROXY_IPS")).toBe("172.31.240.2");
  expect(existsSync(join(root, "proxy", "Caddyfile"))).toBe(true);
});

test("the installer links the admin command and says how to use it", () => {
  const link = join(env.USERCUE_BIN_DIR, "usercue");
  const dir = join(root, "admin-cli");
  const first = install("admin-cli");
  expect(first.code).toBe(0);
  expect(existsSync(link)).toBe(false);
  expect(first.output).not.toContain("Locked out?");

  writeFileSync(join(dir, "usercue"), "#!/bin/sh\n");
  const rerun = install("admin-cli");
  expect(rerun.code).toBe(0);
  expect(readlinkSync(link)).toBe(join(dir, "usercue"));
  expect(rerun.output).toContain("Locked out?");
  expect(rerun.output).toContain("sudo usercue help");

  rmSync(link);
  writeFileSync(link, "mine");
  const kept = install("admin-cli");
  expect(kept.code).toBe(0);
  expect(readFileSync(link, "utf8")).toBe("mine");
  expect(kept.output).toContain(`sudo ${dir}/usercue help`);
  rmSync(link);
});

test("the installer's HTTPS stops before downloading anything when another web server has port 80", () => {
  const result = install("busy-https", ["--domain", "feedback.example.test"], {
    STUB_BUSY: "80:nginx",
  });
  expect(result.code).not.toBe(0);
  expect(result.error).toContain("nginx is already using port 80");
  expect(result.error).toContain("--behind-proxy --domain feedback.example.test");
  expect(result.log).not.toContain("docker compose pull");
  expect(existsSync(join(root, "busy-https"))).toBe(false);
});

test("a fresh install moves off a port that's taken, but a port asked for by name is refused", () => {
  const moved = install("busy-port", [], { STUB_BUSY: "3000:node 3001:node" });
  expect(moved.code).toBe(0);
  expect(moved.output).toContain("node is already using port 3000, so UserCue will use port 3002.");
  expect(moved.setting("PORT")).toBe("3002");
  expect(moved.setting("PUBLIC_URL")).toBe("http://192.0.2.10:3002");

  const refused = install("busy-port-flag", ["--port", "3000"], { STUB_BUSY: "3000:node" });
  expect(refused.code).not.toBe(0);
  expect(refused.error).toContain("node is already using port 3000. Pick another with --port.");
  expect(existsSync(join(root, "busy-port-flag"))).toBe(false);
});

test("a re-run doesn't treat its own containers' ports as taken", () => {
  expect(install("own-ports", ["--domain", "feedback.example.test"]).code).toBe(0);
  const rerun = install("own-ports", [], {
    STUB_BUSY: "80:docker-proxy 443:docker-proxy 3000:docker-proxy",
  });
  expect(rerun.code).toBe(0);
  expect(rerun.setting("PORT")).toBe("3000");
});

test("the address question suggests the web server on port 80 and can add the site to nginx", async () => {
  const nginx = join(root, "nginx-etc");
  mkdirSync(join(nginx, "sites-available"), { recursive: true });
  mkdirSync(join(nginx, "sites-enabled"), { recursive: true });
  const result = await drive(
    "menu-proxy",
    ["\r", "feedback.example.test\r", "\r", "\r", "\r"],
    [],
    { STUB_BUSY: "80:nginx 443:nginx", USERCUE_NGINX_DIR: nginx },
  );
  expect(result.text).toContain("nginx is already using port 80 or 443 on this server");
  expect(result.text).toContain("Behind a web server I already run");
  expect(result.code).toBe(0);
  expect(result.setting("PUBLIC_URL")).toBe("https://feedback.example.test");
  expect(result.setting("USERCUE_PROXY_HOST")).toBe("feedback.example.test");
  const site = join(nginx, "sites-available", "usercue-feedback.example.test.conf");
  expect(readFileSync(site, "utf8")).toContain("proxy_pass http://127.0.0.1:3000;");
  expect(existsSync(join(nginx, "sites-enabled", "usercue-feedback.example.test.conf"))).toBe(true);
  expect(result.log).toContain("nginx -t");
  expect(result.log).toContain(
    "certbot --nginx -d feedback.example.test --non-interactive --redirect",
  );
  expect(result.text).toContain("nginx forwards feedback.example.test to UserCue");
});

test("an nginx site already enabled through a link is left alone", async () => {
  const nginx = join(root, "nginx-linked");
  mkdirSync(join(nginx, "sites-available"), { recursive: true });
  mkdirSync(join(nginx, "sites-enabled"), { recursive: true });
  writeFileSync(join(nginx, "sites-available", "feedback"), "server_name feedback.example.test;\n");
  Bun.spawnSync([
    "ln",
    "-s",
    join(nginx, "sites-available", "feedback"),
    join(nginx, "sites-enabled", "feedback"),
  ]);
  const result = await drive(
    "menu-proxy-linked",
    ["\r", "feedback.example.test\r", "\r", "\r"],
    [],
    { STUB_BUSY: "80:nginx 443:nginx", USERCUE_NGINX_DIR: nginx },
  );
  expect(result.code).toBe(0);
  expect(result.text).toContain("nginx already has a site for feedback.example.test.");
  expect(result.log).not.toContain("nginx -t");
  expect(existsSync(join(nginx, "sites-available", "usercue-feedback.example.test.conf"))).toBe(
    false,
  );
});

test("q quits before anything is written and restores the cursor", async () => {
  const result = await drive("menu-quit", ["q"]);
  expect(result.code).toBe(130);
  expect(result.screen).toContain("\x1b[?25h");
  expect(existsSync(result.dir)).toBe(false);
  expect(result.log).not.toContain("apt-get");
});

test("Ctrl-C restores the cursor and stops", async () => {
  const result = await drive("menu-interrupt", ["\x03"]);
  expect(result.code).toBe(130);
  expect(result.screen).toContain("\x1b[?25h");
  expect(existsSync(result.dir)).toBe(false);
});

test("without a terminal nothing is drawn", () => {
  const result = install("plain-output");
  expect(result.code).toBe(0);
  expect(result.output).not.toContain("\x1b[?25l");
});

test("a fresh unattended install pins the newest stable release and turns on updates", () => {
  const result = install("fresh");
  expect(result.code).toBe(0);
  expect(result.setting("USERCUE_VERSION")).toBe("v1.4.2");
  expect(result.setting("USERCUE_IMAGE")).toBe(`${registry}:v1.4.2`);
  expect(result.setting("USERCUE_DEPLOY_REF")).toBe("");
  expect(result.setting("USERCUE_AUTO_UPDATES")).toBe("on");
  expect(result.setting("USERCUE_UPDATE_WINDOW")).toBe("02:00-03:00");
  expect(result.setting("USERCUE_UPDATE_TIMEZONE")).toBe("Europe/London");
  const units = result.log.indexOf("usercue-update.sh units");
  expect(units).toBeGreaterThan(-1);
  expect(units).toBeLessThan(result.log.indexOf("docker compose up"));
});

test("the server's packages are left alone unless --upgrade is passed", () => {
  const result = install("packages-skipped", [], { STUB_APT_UPGRADES: "2" });
  expect(result.code).toBe(0);
  expect(result.log).not.toContain("apt-get");
});

test("--upgrade upgrades the server's packages without questions before UserCue starts", () => {
  const result = install("packages", ["--upgrade"], { STUB_APT_UPGRADES: "3" });
  expect(result.code).toBe(0);
  expect(result.log).toContain("apt-get frontend=noninteractive -q -y ");
  const update = result.log.indexOf(" update\n");
  const upgrade = result.log.indexOf("=--force-confold upgrade --with-new-pkgs\n");
  expect(update).toBeGreaterThan(-1);
  expect(upgrade).toBeGreaterThan(update);
  expect(upgrade).toBeLessThan(result.log.indexOf("docker compose up"));
  for (const option of [
    "-o DPkg::Lock::Timeout=300",
    "-o Dpkg::Options::=--force-confdef",
    "-o Dpkg::Options::=--force-confold",
  ])
    expect(result.log).toContain(option);
  expect(result.output).toContain("Upgraded 3 packages");
});

test("a re-run with --upgrade upgrades packages after the update script has taken its backup", () => {
  expect(install("packages-rerun", ["--branch", "v1.3.7"]).code).toBe(0);
  const rerun = install("packages-rerun", ["--upgrade"], { STUB_APT_UPGRADES: "1" });
  expect(rerun.code).toBe(0);
  const update = rerun.log.indexOf("usercue-update.sh run --to v1.4.2");
  expect(update).toBeGreaterThan(-1);
  expect(rerun.log.indexOf("=--force-confold upgrade --with-new-pkgs\n")).toBeGreaterThan(update);
  expect(rerun.output).toMatch(/Upgraded 1 package(?!s)/);
});

test("packages that are already up to date aren't upgraded", () => {
  const result = install("packages-current", ["--upgrade"]);
  expect(result.code).toBe(0);
  expect(result.log).not.toContain("=--force-confold upgrade --with-new-pkgs\n");
  expect(result.output).toContain("Packages are up to date");
});

test("a failed package upgrade is reported and the install carries on", () => {
  const result = install("packages-failed", ["--upgrade"], {
    STUB_APT_UPGRADES: "2",
    STUB_APT_UPGRADE_EXIT: "100",
  });
  expect(result.code).toBe(0);
  expect(result.error).toContain("Couldn't upgrade the server's packages");
  expect(result.log).toContain("docker compose up");
});

test("an upgrade apt-get can't plan is reported instead of called up to date", () => {
  const result = install("packages-unplanned", ["--upgrade"], { STUB_APT_PLAN_EXIT: "100" });
  expect(result.code).toBe(0);
  expect(result.error).toContain("apt-get can't plan the upgrade");
  expect(result.output).not.toContain("Packages are up to date");
  expect(result.log).not.toContain("=--force-confold upgrade --with-new-pkgs\n");
});

test("a package update that needs a restart is mentioned at the end", () => {
  const flag = join(root, "reboot-required");
  writeFileSync(flag, "");
  const result = install("packages-reboot", ["--upgrade"], {
    STUB_APT_UPGRADES: "1",
    USERCUE_REBOOT_FLAG: flag,
  });
  expect(result.code).toBe(0);
  expect(result.error).toContain("The server needs a restart to finish installing updates.");
  const offline = install("packages-reboot-offline", ["--upgrade"], {
    STUB_APT_UPDATE_EXIT: "100",
    USERCUE_REBOOT_FLAG: flag,
  });
  expect(offline.error).toContain("Couldn't check for package updates");
  expect(offline.error).toContain("needs a restart");
  expect(install("packages-no-reboot", ["--upgrade"]).error).not.toContain("needs a restart");
});

test("another registry can stand in for the published one, as in the update script", () => {
  const result = install("other-registry", [], { USERCUE_REGISTRY: "localhost:5000/usercue" });
  expect(result.code).toBe(0);
  expect(result.setting("USERCUE_IMAGE")).toBe("localhost:5000/usercue:v1.4.2");
  expect(result.setting("USERCUE_VERSION")).toBe("v1.4.2");
  expect(result.setting("USERCUE_REGISTRY")).toBe("localhost:5000/usercue");
  const rerun = install("other-registry");
  expect(rerun.code).toBe(0);
  expect(rerun.setting("USERCUE_REGISTRY")).toBe("localhost:5000/usercue");
  expect(rerun.setting("USERCUE_IMAGE")).toBe("localhost:5000/usercue:v1.4.2");
  expect(install("published-registry").setting("USERCUE_REGISTRY")).toBe("");
});

test("a re-run keeps a person's own Compose override file in COMPOSE_FILE", () => {
  expect(install("own-override").code).toBe(0);
  const dir = join(root, "own-override");
  writeFileSync(join(dir, "compose.override.yml"), "services: {}\n");
  writeFileSync(join(dir, "docker-compose.updates.yml"), "services: {}\n");
  writeFileSync(
    join(dir, ".env"),
    `${readFileSync(join(dir, ".env"), "utf8")}COMPOSE_FILE=docker-compose.yml:docker-compose.updates.yml\n`,
  );
  const result = install("own-override");
  expect(result.code).toBe(0);
  expect(result.setting("COMPOSE_FILE")).toBe(
    "docker-compose.yml:compose.override.yml:docker-compose.updates.yml",
  );
});

test("update options are checked before anything is written, then saved", () => {
  for (const [name, args] of [
    ["bad-window", ["--update-window", "02:00-02:00"]],
    ["long-window", ["--update-window", "01:00-14:00"]],
    ["half-hour-window", ["--update-window", "02:30-04:00"]],
    ["bad-zone", ["--update-timezone", "Mars/Base"]],
    ["bad-switch", ["--auto-updates", "maybe"]],
  ] as const) {
    const result = install(name, [...args]);
    expect(result.code).not.toBe(0);
    expect(existsSync(join(root, name))).toBe(false);
  }
  const result = install("window", [
    "--auto-updates",
    "off",
    "--update-window",
    "23:00-01:00",
    "--update-timezone",
    "America/New_York",
  ]);
  expect(result.code).toBe(0);
  expect(result.setting("USERCUE_AUTO_UPDATES")).toBe("off");
  expect(result.setting("USERCUE_UPDATE_WINDOW")).toBe("23:00-01:00");
  expect(result.setting("USERCUE_UPDATE_TIMEZONE")).toBe("America/New_York");
  expect(install("window").setting("USERCUE_UPDATE_WINDOW")).toBe("23:00-01:00");
});

test("a time zone the server wouldn't accept is refused even when the file exists", () => {
  const zones = join(root, "zones");
  mkdirSync(join(zones, "Europe"), { recursive: true });
  writeFileSync(join(zones, "Europe", "London"), "");
  writeFileSync(join(zones, "_Base"), "");
  const refused = install("odd-zone", ["--update-timezone", "_Base"], { USERCUE_ZONEINFO: zones });
  expect(refused.code).not.toBe(0);
  expect(existsSync(join(root, "odd-zone"))).toBe(false);
  const saved = install("london-zone", ["--update-timezone", "Europe/London"], {
    USERCUE_ZONEINFO: zones,
  });
  expect(saved.code).toBe(0);
  expect(saved.setting("USERCUE_UPDATE_TIMEZONE")).toBe("Europe/London");
});

test("the summary shows the time zone the update timer ended up using", () => {
  const result = install(
    "zone-fallback",
    ["--auto-updates", "on", "--update-timezone", "America/New_York"],
    { STUB_UNITS_ZONE: "UTC" },
  );
  expect(result.code).toBe(0);
  expect(result.output).toContain("automatic updates on, 02:00 to 03:00 UTC");
  expect(result.output).not.toContain("America/New_York");
});

test("--yes stays on the running major version and says how to move to the next", () => {
  expect(install("major-yes", ["--branch", "v1.3.7"]).code).toBe(0);
  git("tag", "v2.0.0");
  try {
    const result = install("major-yes");
    expect(result.code).toBe(0);
    expect(result.log).toContain("usercue-update.sh run --to v1.4.2");
    expect(result.log).not.toContain("--to v2.0.0");
    expect(result.setting("USERCUE_VERSION")).toBe("v1.4.2");
    expect(result.output).toContain(
      "UserCue v2.0.0 is a new major version, which can need changes on the server. Read its release notes, then run the installer again with --branch v2.0.0 to move to it.",
    );
    const again = install("major-yes");
    expect(again.code).toBe(0);
    expect(again.log).not.toContain("usercue-update.sh run");
    expect(again.output).toContain("UserCue v2.0.0 is a new major version");
  } finally {
    git("tag", "-d", "v2.0.0");
  }
});

test("--yes leaves out a release that was rolled back, unless it's asked for by name", () => {
  expect(install("skipped", ["--branch", "v1.3.7"]).code).toBe(0);
  const dir = join(root, "skipped");
  writeFileSync(join(dir, ".update-skip"), "v1.4.2\n");
  const again = install("skipped");
  expect(again.code).toBe(0);
  expect(again.log).not.toContain("usercue-update.sh run");
  expect(again.setting("USERCUE_VERSION")).toBe("v1.3.7");
  git("tag", "v1.4.3");
  try {
    writeFileSync(join(dir, ".update-skip"), "v1.4.3\n");
    const older = install("skipped");
    expect(older.code).toBe(0);
    expect(older.log).toContain("usercue-update.sh run --to v1.4.2");
    expect(older.setting("USERCUE_VERSION")).toBe("v1.4.2");
    const named = install("skipped", ["--branch", "v1.4.3"]);
    expect(named.code).toBe(0);
    expect(named.log).toContain("usercue-update.sh run --to v1.4.3");
  } finally {
    git("tag", "-d", "v1.4.3");
  }
});

test("an install from the previous installer still moves to the newest release", () => {
  const dir = legacyInstall("legacy-major");
  git("tag", "v2.0.0");
  try {
    const result = install("legacy-major");
    expect(result.code).toBe(0);
    expect(result.log).toContain("usercue-update.sh run --to v2.0.0");
  } finally {
    git("tag", "-d", "v2.0.0");
  }
  expect(existsSync(dir)).toBe(true);
});

test("an existing install in a folder with a space still runs, without automatic updates", () => {
  expect(install("space-existing").code).toBe(0);
  renameSync(join(root, "space-existing"), join(root, "space existing"));
  const result = install("space existing", [], { STUB_UNITS_EXIT: "65" });
  expect(result.code).toBe(0);
  expect(result.output).toContain(
    "Automatic updates need an install folder whose path has only letters, numbers, dots, dashes, underscores and slashes, so they aren't set up for this one.",
  );
  expect(result.log).toContain("docker compose up");
});

test("an existing install still opens when GitHub can't be reached", async () => {
  expect(install("offline").code).toBe(0);
  renameSync(upstream, upstream + "-away");
  try {
    const menu = await drive("offline", ["q"]);
    expect(menu.text).toContain("Couldn't reach GitHub to check for new releases.");
    expect(menu.text).toContain("Automatic updates");
    const rerun = install("offline");
    expect(rerun.code).toBe(0);
    expect(rerun.output + rerun.error).toContain(
      "Couldn't reach GitHub to check for new releases.",
    );
    expect(rerun.log).not.toContain("usercue-update.sh run");
    expect(install("offline-fresh").code).not.toBe(0);
  } finally {
    renameSync(upstream + "-away", upstream);
  }
}, 20_000);

test("an install from the previous installer still opens when GitHub can't be reached", async () => {
  legacyInstall("legacy-offline");
  renameSync(upstream, upstream + "-away");
  try {
    const menu = await drive("legacy-offline", ["q"]);
    expect(menu.text).toContain("Couldn't reach GitHub to check for new releases.");
    expect(menu.text).toContain("Automatic updates");
    expect(menu.text).not.toContain("Update to");
    const rerun = install("legacy-offline");
    expect(rerun.code).toBe(0);
    expect(rerun.log).not.toContain("usercue-update.sh run");
    expect(rerun.setting("USERCUE_IMAGE")).toBe(`${registry}:latest`);
    expect(rerun.setting("USERCUE_PULL_POLICY")).toBe("never");
    expect(rerun.log).not.toMatch(/docker compose pull .*app/);
    expect(rerun.setting("USERCUE_DEPLOY_REF")).toBe("");
    expect(rerun.setting("USERCUE_VERSION") ?? "").toBe("");
  } finally {
    renameSync(upstream + "-away", upstream);
  }
}, 20_000);

test("an install folder with a space is refused before anything is written", () => {
  const spaced = join(root, "with space");
  const result = install("spaced", ["--dir", spaced]);
  expect(result.code).not.toBe(0);
  expect(result.error).toContain("letters, numbers");
  expect(existsSync(spaced)).toBe(false);
});

test("re-running an install from the previous installer moves it to the newest release with a backup", () => {
  const dir = legacyInstall("legacy");
  const result = install("legacy");
  expect(result.code).toBe(0);
  expect(result.log).toContain("usercue-update.sh run --to v1.4.2 --allow-major");
  expect(result.log.indexOf("usercue-update.sh run")).toBeLessThan(
    result.log.indexOf("usercue-update.sh units"),
  );
  expect(result.setting("USERCUE_VERSION")).toBe("v1.4.2");
  expect(result.setting("USERCUE_AUTO_UPDATES")).toBe("off");
  expect(result.setting("SECRET_KEY")).toBe("old-secret");
  expect(readFileSync(join(dir, ".env"), "utf8")).toContain("POSTGRES_PASSWORD=old-password");
});

test("a piped re-run finishes every step when the update reads from stdin", () => {
  const dir = legacyInstall("legacy-piped");
  const log = join(root, "legacy-piped.log");
  writeFileSync(log, "");
  const result = Bun.spawnSync(
    ["bash", "-c", 'cat "$0" | bash -s -- --dir "$1" --yes', installer, dir],
    { env: { ...env, COMMAND_LOG: log, STUB_READ_STDIN: "1" } },
  );
  const commands = readFileSync(log, "utf8");
  expect(result.exitCode).toBe(0);
  expect(commands).toContain("usercue-update.sh run --to v1.4.2 --allow-major");
  expect(commands).toContain("usercue-update.sh units");
  expect(commands).toContain("docker compose up");
  expect(result.stdout.toString()).toContain("UserCue is running.");
});

function rolledBack(name: string) {
  const dir = legacyInstall(name);
  const rollback = "usercue-rollback:20261209T020000Z";
  const env = readFileSync(join(dir, ".env"), "utf8")
    .replace(/^USERCUE_IMAGE=.*$/m, `USERCUE_IMAGE=${rollback}`)
    .replace(/^USERCUE_MANAGED_IMAGE=.*$/m, `USERCUE_MANAGED_IMAGE=${rollback}`)
    .replace(/^USERCUE_PULL_POLICY=.*$/m, "USERCUE_PULL_POLICY=never");
  writeFileSync(join(dir, ".env"), env);
  return rollback;
}

test("after a failed move to releases is rolled back, a re-run tries the update again", () => {
  rolledBack("legacy-rolled-back");
  const result = install("legacy-rolled-back");
  expect(result.code).toBe(0);
  expect(result.log).toContain("usercue-update.sh run --to v1.4.2 --allow-major");
  expect(result.log).not.toContain("docker build");
  expect(result.setting("USERCUE_IMAGE")).toBe(`${registry}:v1.4.2`);
});

test("an install from the previous installer doesn't retry a release that was rolled back", () => {
  const rollback = rolledBack("legacy-skipped");
  writeFileSync(join(root, "legacy-skipped", ".update-skip"), "v1.4.2\n");
  const result = install("legacy-skipped");
  expect(result.code).toBe(0);
  expect(result.log).not.toContain("usercue-update.sh run");
  expect(result.setting("USERCUE_IMAGE")).toBe(rollback);
  expect(result.output + result.error).toContain(
    "UserCue v1.4.2 was rolled back on this server, so it isn't installed again. To try it again, run the installer with --branch v1.4.2.",
  );
});

test("changing the port after a rollback keeps the restored image without pulling or building it", async () => {
  const rollback = rolledBack("legacy-rolled-back-port");
  const result = await drive("legacy-rolled-back-port", ["\x1b[B", "\x1b[B", "\r", "\r", "\r"]);
  expect(result.code).toBe(0);
  expect(result.setting("USERCUE_IMAGE")).toBe(rollback);
  expect(result.setting("USERCUE_PULL_POLICY")).toBe("never");
  expect(result.log).not.toContain("docker build");
  expect(result.log).not.toMatch(/docker compose pull .*app/);
  expect(result.log).toContain("docker compose up");
}, 20_000);

test("a failed update stops the installer and says the backup was restored", () => {
  legacyInstall("legacy-failed");
  const result = install("legacy-failed", [], { STUB_RUN_EXIT: "10" });
  expect(result.code).not.toBe(0);
  expect(result.error).toContain("was restored from the backup");
  expect(result.log).not.toContain("docker compose up");
});

test("an error from the update script after the update worked doesn't say it was rolled back", () => {
  legacyInstall("legacy-late-error");
  const result = install("legacy-late-error", [], { STUB_RUN_EXIT: "1", STUB_LAST_RESULT: "ok" });
  expect(result.code).toBe(0);
  expect(result.output + result.error).toContain(
    "UserCue v1.4.2 is running, but the update stopped with an error afterwards.",
  );
  expect(result.error).not.toContain("restored from the backup");
  expect(result.log).toContain("docker compose up");
});

test("an unexpected error from the update script says where to look, not that it rolled back", () => {
  legacyInstall("legacy-odd-error");
  const result = install("legacy-odd-error", [], { STUB_RUN_EXIT: "1" });
  expect(result.code).not.toBe(0);
  expect(result.error).toContain("The update stopped with an error.");
  expect(result.error).not.toContain("restored from the backup");
  expect(result.log).not.toContain("docker compose up");
});

test("a release install isn't moved back to an older release", () => {
  expect(install("no-downgrade").code).toBe(0);
  const result = install("no-downgrade", ["--branch", "v1.3.7"]);
  expect(result.code).not.toBe(0);
  expect(result.error).toContain("newer than v1.3.7");
  expect(result.setting("USERCUE_VERSION")).toBe("v1.4.2");
});

test("without systemd the install carries on and says why updates are off", () => {
  const result = install("no-systemd", [], { STUB_UNITS_EXIT: "6" });
  expect(result.code).toBe(0);
  expect(result.output).toContain("Automatic updates need systemd");
});

test("DNS that doesn't point here offers to continue anyway", async () => {
  const result = await drive(
    "menu-dns",
    ["\r", "feedback.example.test\r", "\x1b[B", "\r", "\r", "\r"],
    [],
    { FIXTURE_RESOLVED: "203.0.113.9" },
  );
  expect(result.text).toContain("doesn't point at this server");
  expect(result.text).toContain("Check again");
  expect(result.code).toBe(0);
  expect(result.setting("PUBLIC_URL")).toBe("https://feedback.example.test");
});

test("the window picker changes hours with the arrow keys and refuses an empty window", async () => {
  const result = await drive("menu-window", [
    "\x1b[B",
    "\r",
    "\r",
    "\x1b[B",
    "\r",
    "\x1b[C",
    "\r",
    "\t",
    "\x1b[C",
    "\x1b[C",
    "\r",
    "America/New_York\r",
    "\r",
  ]);
  expect(result.text).toContain("Choose a window of 1 to 12 hours.");
  expect(result.code).toBe(0);
  expect(result.setting("USERCUE_AUTO_UPDATES")).toBe("on");
  expect(result.setting("USERCUE_UPDATE_WINDOW")).toBe("03:00-05:00");
  expect(result.setting("USERCUE_UPDATE_TIMEZONE")).toBe("America/New_York");
}, 20_000);

test("re-running on an existing install opens a menu with updates, backups and the last update", async () => {
  expect(install("menu").code).toBe(0);
  const dir = join(root, "menu");
  const backup = "20261201T020000Z-v1.4.1";
  mkdirSync(join(dir, "backups", backup), { recursive: true });
  writeFileSync(join(dir, "backups", backup, "meta"), "version=v1.4.1\n");
  writeFileSync(
    join(dir, ".update-state"),
    "LAST_RESULT=ok\nLAST_FROM=v1.4.1\nLAST_TO=v1.4.2\nLAST_AT=2026-12-01T02:14:00Z\nLAST_REASON=\n",
  );
  git("tag", "v1.4.3");
  try {
    const menu = await drive("menu", ["q"]);
    expect(menu.text).toContain("Update to v1.4.3");
    expect(menu.text).toContain("Restore the backup from 1 December 2026 (v1.4.1)");
    expect(menu.text).toContain("Last update: v1.4.1 to v1.4.2 on 1 December 2026");
    expect(menu.log).not.toContain("docker compose up");

    const off = await drive("menu", ["\x1b[B", "\r", "\x1b[B", "\x1b[B", "\r", "q"]);
    expect(off.setting("USERCUE_AUTO_UPDATES")).toBe("off");
    expect(off.log).toContain("usercue-update.sh units");

    const restore = await drive("menu", ["\x1b[B", "\x1b[B", "\x1b[B", "\r", "\r"]);
    expect(restore.log).toContain(`usercue-update.sh restore ${backup}`);
    expect(restore.code).toBe(0);

    const late = await drive("menu", ["\x1b[B", "\x1b[B", "\x1b[B", "\r", "\r"], [], {
      STUB_RESTORE_EXIT: "1",
      STUB_LAST_RESULT: "restored",
    });
    expect(late.code).toBe(0);
    expect(late.text).toContain("The backup was restored, but the restore stopped with an error");
    expect(late.text).not.toContain("didn't start from the backup");

    const failed = await drive("menu", ["\x1b[B", "\x1b[B", "\x1b[B", "\r", "\r"], [], {
      STUB_RESTORE_EXIT: "11",
    });
    expect(failed.code).not.toBe(0);
    expect(failed.text).toContain("UserCue didn't start from the backup.");

    const busy = await drive("menu", ["\x1b[B", "\x1b[B", "\x1b[B", "\r", "\r"], [], {
      STUB_RESTORE_EXIT: "4",
    });
    expect(busy.code).not.toBe(0);
    expect(busy.text).toContain("Another update task is running.");

    const stale = await drive("menu", ["\x1b[B", "\x1b[B", "\x1b[B", "\r", "\r"], [], {
      STUB_RESTORE_EXIT: "1",
    });
    expect(stale.code).not.toBe(0);
    expect(stale.text).toContain("The restore stopped with an error.");
    expect(stale.text).not.toContain("The backup was restored");
  } finally {
    git("tag", "-d", "v1.4.3");
  }
}, 60_000);

test("updating from the menu leaves the server's packages alone, even with --upgrade", async () => {
  expect(install("menu-update", ["--branch", "v1.3.7"]).code).toBe(0);
  const update = await drive("menu-update", ["\r"], ["--upgrade"], { STUB_APT_UPGRADES: "2" });
  expect(update.code).toBe(0);
  expect(update.log).toContain("usercue-update.sh run --to v1.4.2");
  expect(update.log).not.toContain("apt-get");
}, 30_000);

test("the menu offers the newest release of this major version and the next major version", async () => {
  expect(install("major-menu", ["--branch", "v1.3.7"]).code).toBe(0);
  git("tag", "v2.0.0");
  try {
    const menu = await drive("major-menu", ["q"]);
    expect(menu.text).toContain("Update to v1.4.2");
    expect(menu.text).toContain("Update to v2.0.0");
    expect(menu.text).toContain("a new major version: read what's changed first");
    const major = await drive("major-menu", ["\x1b[B", "\r"]);
    expect(major.log).toContain("usercue-update.sh run --to v2.0.0");
    expect(major.setting("USERCUE_VERSION")).toBe("v2.0.0");
  } finally {
    git("tag", "-d", "v2.0.0");
  }
}, 30_000);
