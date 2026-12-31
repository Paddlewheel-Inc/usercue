import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { staffSession, withDatabase } from "../test/database";
import { app } from "./app";
import { env } from "./env";
import { uploadedFiles, videoHeaderMatches } from "./routes/uploads";

test("uploaded images use the same sandbox policy on both public paths", async () => {
  const original = env.dataDir;
  const dir = mkdtempSync(join(tmpdir(), "usercue-media-"));
  try {
    env.dataDir = dir;
    mkdirSync(join(dir, "uploads"));
    await Bun.write(join(dir, "uploads", "logo.svg"), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const responses = [
      await app.request("/uploads/logo.svg"),
      await uploadedFiles.request("/logo.svg"),
    ];
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(response.headers.get("content-security-policy")).toContain("sandbox");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    }
  } finally {
    env.dataDir = original;
    rmSync(dir, { recursive: true, force: true });
  }
});

function bytes(text: string, prefix = [0, 0, 0, 32]) {
  return Uint8Array.from(
    [...prefix, ...text.slice(0, 8)].map((item) =>
      typeof item === "number" ? item : item.charCodeAt(0),
    ),
  );
}

describe("video file headers", () => {
  test("accepts a real MP4, MOV, or WebM header", () => {
    expect(videoHeaderMatches("mp4", bytes("ftypisom"))).toBe(true);
    expect(videoHeaderMatches("mov", bytes("ftypqt  "))).toBe(true);
    expect(videoHeaderMatches("webm", Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3))).toBe(true);
  });

  test("rejects a file whose contents do not match the video type", () => {
    const html = new TextEncoder().encode("<!DOCTYPE html><html></html>");
    expect(videoHeaderMatches("mp4", html)).toBe(false);
    expect(videoHeaderMatches("webm", bytes("ftypisom"))).toBe(false);
    expect(videoHeaderMatches("mp4", Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3))).toBe(false);
  });
});

test.skipIf(!process.env.TEST_DATABASE_URL)("API keys can upload images through /api/v1", () =>
  withDatabase(
    staffSession +
      `
    import { mkdtempSync, rmSync } from "node:fs";
    import { tmpdir } from "node:os";
    import { join } from "node:path";
    import { env } from "./apps/server/src/env";
    const dir = mkdtempSync(join(tmpdir(), "usercue-api-upload-"));
    env.dataDir = dir;
    try {
      const create = await app.request("/api/settings/api-keys", { method: "POST", headers,
        body: JSON.stringify({ name: "Writer", permissions: ["dashboard"], expiry: "never" }) });
      assert.equal(create.status, 201, await create.clone().text());
      const key = (await create.json()).key;
      const upload = (auth) => {
        const form = new FormData();
        form.append("file", new File([Uint8Array.of(0x89, 0x50, 0x4e, 0x47)], "banner.png", { type: "image/png" }));
        return app.request("/api/v1/uploads", { method: "POST", headers: auth, body: form });
      };
      assert.equal((await upload({})).status, 401);
      const ok = await upload({ Authorization: "Bearer " + key });
      assert.equal(ok.status, 201, await ok.clone().text());
      const { url } = await ok.json();
      assert.match(url, /^\\/api\\/uploads\\/[A-Za-z0-9_-]+\\.png$/);
      assert.equal((await app.request(url)).status, 200);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  `,
  ),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "clearing out unused videos keeps the ones in tasks",
  async () => {
    const work = mkdtempSync(join(tmpdir(), "uc_data_videos_"));
    const previous = process.env.DATA_DIR;
    process.env.DATA_DIR = work;
    try {
      await withDatabase(`${staffSession}
        import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
        import { join } from "node:path";
        const dir = join(process.env.DATA_DIR, "uploads");
        mkdirSync(dir, { recursive: true });
        const [described, commented, unused] = ["a", "b", "c"].map((letter) => letter.repeat(16) + ".mp4");
        for (const name of [described, commented, unused]) {
          writeFileSync(join(dir, name), "video");
          utimesSync(join(dir, name), 1700000000, 1700000000);
        }
        const send = (path, body) => app.request(path, { method: "POST", headers, body: JSON.stringify(body) });
        const task = await (await send("/api/tasks", { title: "Demo", description: "![demo](/api/uploads/" + described + ")" })).json();
        assert.equal((await send("/api/tasks/" + task.id + "/activity", { body: "![demo](/api/uploads/" + commented + ")" })).status, 201);

        const form = new FormData();
        form.append("file", new File([new TextEncoder().encode("\\0\\0\\0\\x18ftypisom")], "new.mp4", { type: "video/mp4" }));
        const uploaded = await app.request("/api/uploads", { method: "POST", headers: { Cookie: cookie }, body: form });
        assert.equal(uploaded.status, 201, await uploaded.clone().text());
        assert.deepEqual([described, commented, unused].map((name) => existsSync(join(dir, name))), [true, true, false]);
      `);
    } finally {
      if (previous === undefined) delete process.env.DATA_DIR;
      else process.env.DATA_DIR = previous;
      rmSync(work, { recursive: true, force: true });
    }
  },
);
