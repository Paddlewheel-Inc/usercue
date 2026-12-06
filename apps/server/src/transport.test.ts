import { expect, test } from "bun:test";
import { constants } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("strict integrations can reach a trusted hybrid peer and decline a classical-only peer", async () => {
  const dir = mkdtempSync(join(tmpdir(), "usercue-tls-"));
  const cert = join(dir, "cert.pem");
  const key = join(dir, "key.pem");
  const moduleUrl = fileURLToPath(new URL("./transport.ts", import.meta.url));
  const peers: Bun.Server<undefined>[] = [];
  try {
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
      "subjectAltName=IP:127.0.0.1",
      "-keyout",
      key,
      "-out",
      cert,
    ]);
    if (issued.exitCode) throw new Error(issued.stderr.toString());
    for (const group of ["X25519MLKEM768", "X25519"]) {
      const tls = {
        cert: readFileSync(cert),
        key: readFileSync(key),
        minVersion: constants.TLS1_3_VERSION,
        ecdhCurve: group,
      };
      peers.push(
        Bun.serve({ hostname: "127.0.0.1", port: 0, tls, fetch: () => new Response("fixture") }),
      );
    }
    const [hybrid, classical] = peers.map((p) => p.url.href);
    const script = `
      import assert from "node:assert/strict";
      import { fetchIntegration } from ${JSON.stringify(moduleUrl)};
      const [hybrid, classical] = process.argv.slice(1);
      assert.equal(await (await fetchIntegration(hybrid)).text(), "fixture");
      if (process.env.INTEGRATION_TLS_KEY_EXCHANGE === "hybrid-only") {
        await assert.rejects(fetchIntegration(classical));
        await assert.rejects(fetchIntegration("http://localhost"), /require HTTPS/);
      } else {
        assert.equal((await fetchIntegration(classical)).status,200);
      }
    `;
    for (const mode of ["auto", "hybrid-only"]) {
      const child = Bun.spawn([process.execPath, "-e", script, hybrid!, classical!], {
        env: { ...process.env, INTEGRATION_TLS_KEY_EXCHANGE: mode, NODE_EXTRA_CA_CERTS: cert },
        stdout: "ignore",
        stderr: "pipe",
      });
      const error = await new Response(child.stderr).text();
      expect(await child.exited, error).toBe(0);
    }
  } finally {
    await Promise.all(peers.map((peer) => peer.stop(true)));
    rmSync(dir, { recursive: true, force: true });
  }
});

test("strict PostgreSQL refuses a plaintext server even when the URL requests plaintext", async () => {
  let sslRequests = 0;
  let plaintext = false;
  const server = createServer((socket) => {
    socket.setTimeout(1500, () => socket.destroy());
    socket.on("error", () => {});
    socket.once("data", (first) => {
      if (Buffer.isBuffer(first) && first.length === 8 && first.readUInt32BE(4) === 80877103) {
        sslRequests++;
        socket.write("N");
        socket.once("data", () => {
          plaintext = true;
          socket.end();
        });
      } else {
        plaintext = true;
        socket.end();
      }
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test port");
    const dbFile = fileURLToPath(new URL("./db.ts", import.meta.url));
    const script = `import assert from "node:assert/strict"; import {db} from ${JSON.stringify(dbFile)};
      await assert.rejects(db.query("SELECT 1").get()); process.exit(0);`;
    const child = Bun.spawn([process.execPath, "-e", script], {
      env: {
        ...process.env,
        DATABASE_TLS_KEY_EXCHANGE: "hybrid-only",
        DATABASE_URL: `postgres://test@127.0.0.1:${address.port}/db?sslmode=disable`,
      },
      stdout: "ignore",
      stderr: "pipe",
    });
    const error = await new Response(child.stderr).text();
    expect(await child.exited, error).toBe(0);
    expect(sslRequests).toBeGreaterThan(0);
    expect(plaintext).toBe(false);
  } finally {
    server.close();
  }
});
