import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const modulePath = fileURLToPath(new URL("./secret.ts", import.meta.url));
async function worker(dir: string, script: string) {
  const child = Bun.spawn(
    [
      process.execPath,
      "-e",
      `import { encryptSecret, decryptSecret } from ${JSON.stringify(modulePath)}; ${script}`,
    ],
    {
      env: { ...process.env, DATA_DIR: dir, SECRET_KEY: "" },
      stderr: "pipe",
      stdout: "pipe",
    },
  );
  const [out, error, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(error);
  return out.trim();
}

test("workers starting together can read each other's stored secrets", async () => {
  const dir = mkdtempSync(join(tmpdir(), "usercue-key-"));
  try {
    const messages = await Promise.all(
      Array.from({ length: 6 }, () => worker(dir, 'console.log(encryptSecret("shared setting"));')),
    );
    expect(new Set(messages).size).toBe(messages.length);
    expect(
      await worker(dir, `console.log(${JSON.stringify(messages)}.map(decryptSecret).join(","));`),
    ).toBe(Array(6).fill("shared setting").join(","));
    expect(readdirSync(dir)).toEqual([".secret"]);
    const file = join(dir, ".secret");
    expect(readFileSync(file, "utf8")).toMatch(/^[a-f0-9]{64}$/);
    writeFileSync(file, "damaged");
    await expect(worker(dir, 'encryptSecret("setting");')).rejects.toThrow("Restore the key");
    expect(readFileSync(file, "utf8")).toBe("damaged");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("existing AES-GCM settings need the full authentication tag", async () => {
  const dir = mkdtempSync(join(tmpdir(), "usercue-legacy-key-"));
  try {
    const { createCipheriv, randomBytes } = await import("node:crypto");
    const key = randomBytes(32);
    writeFileSync(join(dir, ".secret"), key.toString("hex"), { mode: 0o600 });
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const text = Buffer.concat([cipher.update("stored setting", "utf8"), cipher.final()]);
    const value = Buffer.concat([iv, cipher.getAuthTag(), text]);
    const read = (value: Buffer) =>
      worker(dir, `console.log(decryptSecret(${JSON.stringify(value.toString("base64url"))}));`);
    expect(await read(value)).toBe("stored setting");
    await expect(read(value.subarray(0, 20))).rejects.toThrow("Incomplete encrypted secret");
    value[12] = value[12]! ^ 1;
    await expect(read(value)).rejects.toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a changed key gives a clear error instead of a crypto failure", async () => {
  const first = mkdtempSync(join(tmpdir(), "usercue-old-key-"));
  const second = mkdtempSync(join(tmpdir(), "usercue-new-key-"));
  try {
    const saved = await worker(first, 'console.log(encryptSecret("client secret"));');
    await expect(worker(second, `decryptSecret(${JSON.stringify(saved)});`)).rejects.toThrow(
      "SECRET_KEY or DATA_DIR/.secret has changed",
    );
  } finally {
    rmSync(first, { recursive: true, force: true });
    rmSync(second, { recursive: true, force: true });
  }
});
