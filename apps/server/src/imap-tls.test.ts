import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type FakeImap, startFakeImap } from "../test/imapServer";
import { openImap } from "./imap";

const dir = mkdtempSync(join(tmpdir(), "usercue-imap-tls-"));
const certFile = join(dir, "cert.pem");
const keyFile = join(dir, "key.pem");
const servers: FakeImap[] = [];
const hybridBun = Bun.semver.satisfies(Bun.version, ">=1.4.5");

beforeAll(() => {
  const issued = Bun.spawnSync([
    "openssl",
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:P-256",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=DNS:localhost,IP:127.0.0.1",
    "-keyout",
    keyFile,
    "-out",
    certFile,
  ]);
  if (issued.exitCode) throw new Error(issued.stderr.toString());
});

afterAll(async () => {
  await Promise.all(servers.map((server) => server.close()));
  rmSync(dir, { recursive: true, force: true });
});

async function fake(mode: "tls" | "starttls", ecdhCurve?: string) {
  const server = await startFakeImap({
    user: "inbox",
    pass: "secret",
    messages: [{ uid: 1, raw: "Subject: Hi\r\n\r\nHello" }],
    tls: {
      mode,
      options: {
        cert: readFileSync(certFile),
        key: readFileSync(keyFile),
        ...(ecdhCurve ? { ecdhCurve, minVersion: "TLSv1.3" as const } : {}),
      },
    },
  });
  servers.push(server);
  return server;
}

async function connectInChild(port: number, security: string, mode: string) {
  const moduleUrl = fileURLToPath(new URL("./imap.ts", import.meta.url));
  const script = `
    import { closeImap, openImap } from ${JSON.stringify(moduleUrl)};
    const [port, security] = process.argv.slice(1);
    const client = await openImap({ host: "localhost", port: Number(port), security, user: "inbox", pass: "secret" });
    const box = await client.mailboxOpen("INBOX");
    await closeImap(client);
    console.log(String(box.uidValidity));
  `;
  const child = Bun.spawn([process.execPath, "-e", script, String(port), security], {
    env: { ...process.env, INTEGRATION_TLS_KEY_EXCHANGE: mode, NODE_EXTRA_CA_CERTS: certFile },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, error, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { ok: code === 0 && out.trim() === "42", error };
}

test("TLS and STARTTLS refuse a certificate that is not trusted", async () => {
  for (const mode of ["tls", "starttls"] as const) {
    const server = await fake(mode);
    await expect(
      openImap({
        host: "localhost",
        port: server.port,
        security: mode,
        user: "inbox",
        pass: "secret",
        timeoutMs: 5000,
      }),
    ).rejects.toThrow();
    expect(server.commands.some((command) => command.startsWith("LOGIN"))).toBe(false);
  }
});

test("TLS and STARTTLS sign in over an encrypted connection", async () => {
  for (const mode of ["tls", "starttls"] as const) {
    const server = await fake(mode);
    const result = await connectInChild(server.port, mode, "auto");
    expect(result.ok, result.error).toBe(true);
    const login = server.commands.indexOf("LOGIN ***");
    expect(login).toBeGreaterThanOrEqual(0);
    if (mode === "starttls") expect(server.commands.indexOf("STARTTLS")).toBeLessThan(login);
  }
});

test.skipIf(!hybridBun)("hybrid-only IMAP needs a hybrid key exchange", async () => {
  for (const mode of ["tls", "starttls"] as const) {
    const hybrid = await fake(mode, "X25519MLKEM768");
    const hybridResult = await connectInChild(hybrid.port, mode, "hybrid-only");
    expect(hybridResult.ok, hybridResult.error).toBe(true);
    const classical = await fake(mode, "X25519");
    expect((await connectInChild(classical.port, mode, "hybrid-only")).ok).toBe(false);
    expect(classical.commands.some((command) => command.startsWith("LOGIN"))).toBe(false);
  }
});
