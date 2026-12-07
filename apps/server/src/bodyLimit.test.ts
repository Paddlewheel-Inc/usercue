import { expect, test } from "bun:test";
import { limitBodies } from "./bodyLimit";
import { readZip, zipStream } from "./zip";

test("only the restore route takes large bodies", async () => {
  const seen: { path: string; bytes: number; ip: string | null }[] = [];
  const server = Bun.serve({
    port: 4341,
    maxRequestBodySize: 1000,
    fetch: limitBodies(
      async (request: Request, current: Bun.Server<undefined>) => {
        try {
          const bytes = (await request.arrayBuffer()).byteLength;
          seen.push({
            path: new URL(request.url).pathname,
            bytes,
            ip: current.requestIP(request)?.address ?? null,
          });
          return new Response("ok");
        } catch {
          return new Response("cut", { status: 413 });
        }
      },
      { normal: 100, large: 1000 },
    ),
  });
  try {
    const url = (path: string) => `http://127.0.0.1:${server.port}${path}`;
    const post = (path: string, body: BodyInit) => fetch(url(path), { method: "POST", body });
    const bytes = (n: number) => new Uint8Array(n);
    const stream = (n: number) =>
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes(n));
          controller.close();
        },
      });
    expect((await post("/api/posts", bytes(50))).status).toBe(200);
    expect((await post("/api/posts", bytes(500))).status).toBe(413);
    expect((await post("/api/backup/restore", bytes(500))).status).toBe(200);
    expect((await post("/api/v1/backup/restore", bytes(500))).status).toBe(200);
    expect((await post("/api/backup/restore/", bytes(500))).status).toBe(413);
    expect(
      (await fetch(url("/api/backup/restore"), { method: "PUT", body: bytes(500) })).status,
    ).toBe(413);
    expect((await post("/api/posts", stream(500))).status).toBe(413);
    expect((await post("/api/posts", stream(50))).status).toBe(200);
    expect((await post("/api/backup/restore", stream(500))).status).toBe(200);
    expect(seen.map((item) => item.bytes)).toEqual([50, 500, 500, 50, 500]);
    expect(seen.every((item) => item.ip !== null)).toBe(true);
  } finally {
    server.stop(true);
  }
});

test("a streamed zip reads back", async () => {
  const text = new TextEncoder().encode("hello ".repeat(200));
  const binary = crypto.getRandomValues(new Uint8Array(300));
  const large = crypto.getRandomValues(new Uint8Array(65_536)).subarray(0, 50_000);
  const onDisk = `${process.env.TMPDIR ?? "/tmp"}/uc_zip_${crypto.randomUUID()}.bin`;
  await Bun.write(onDisk, large);
  const zip = new Uint8Array(
    await new Response(
      zipStream([
        { name: "backup.json", read: () => text },
        { name: "uploads/a.png", read: async () => binary },
        { name: "uploads/b.bin", read: () => new Uint8Array(), path: onDisk },
      ]),
    ).arrayBuffer(),
  );
  const files = readZip(zip, 100_000);
  expect(files.map((file) => file.name)).toEqual(["backup.json", "uploads/a.png", "uploads/b.bin"]);
  expect(Buffer.from(files[0]!.data).equals(Buffer.from(text))).toBe(true);
  expect(Buffer.from(files[1]!.data).equals(Buffer.from(binary))).toBe(true);
  expect(Buffer.from(files[2]!.data).equals(Buffer.from(large))).toBe(true);
  await Bun.file(onDisk).delete();
});

test("zip entries save to disk and refuse damage", async () => {
  const { mkdtempSync, openSync, readFileSync, writeFileSync, existsSync, rmSync } = await import(
    "node:fs"
  );
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { createZip, fileSource, listZip, saveZipEntry } = await import("./zip");
  const dir = mkdtempSync(join(tmpdir(), "uc_zip_"));
  try {
    const big = crypto.getRandomValues(new Uint8Array(65_536));
    const text = new TextEncoder().encode("abc ".repeat(5000));
    const zipPath = join(dir, "a.zip");
    writeFileSync(
      zipPath,
      createZip([
        { name: "big.bin", data: big },
        { name: "t.txt", data: text },
      ]),
    );
    const source = fileSource(openSync(zipPath, "r"));
    const [first, second] = listZip(source, 1_000_000);
    saveZipEntry(source, first!, join(dir, "big.bin"));
    saveZipEntry(source, second!, join(dir, "t.txt"));
    expect(Buffer.from(readFileSync(join(dir, "big.bin"))).equals(Buffer.from(big))).toBe(true);
    expect(Buffer.from(readFileSync(join(dir, "t.txt"))).equals(Buffer.from(text))).toBe(true);
    expect(() =>
      saveZipEntry(source, { ...first!, crc: first!.crc ^ 1 }, join(dir, "bad")),
    ).toThrow();
    expect(existsSync(join(dir, "bad")) || existsSync(join(dir, "bad.part"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
