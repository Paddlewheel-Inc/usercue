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

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "unused guest images are removed and limited",
  async () => {
    const work = mkdtempSync(join(tmpdir(), "uc_data_guests_"));
    const previous = process.env.DATA_DIR;
    process.env.DATA_DIR = work;
    try {
      await withDatabase(`${staffSession}
        import { existsSync } from "node:fs";
        import { join } from "node:path";
        import { GUEST_UPLOAD_QUOTA, sweepGuestUploads } from "./apps/server/src/guestUploads";
        let address = 0;
        const upload = async (auth = {}) => {
          const form = new FormData();
          form.append("file", new File([Uint8Array.of(0x89, 0x50, 0x4e, 0x47)], "a.png", { type: "image/png" }));
          return app.request("/api/uploads", { method: "POST", headers: auth, body: form });
        };
        const name = async (auth) => {
          const res = await upload(auth);
          assert.equal(res.status, 201, await res.clone().text());
          return (await res.json()).url.split("/").pop();
        };
        const path = (file) => join(process.env.DATA_DIR, "uploads", file);
        const age = () => db.query("UPDATE guest_uploads SET created_at = 0").run();

        const unused = await name();
        const posted = await name();
        const logo = await name();
        const staff = await name({ Cookie: cookie });
        await db.query("INSERT INTO boards (slug, name) VALUES ('art', 'Art')").run();
        await db.query("INSERT INTO posts (board_id, title, body, author_name) SELECT id, 'Picture', ?, 'Guest' FROM boards WHERE slug = 'art'")
          .run('<img src="/api/uploads/' + posted + '">');
        await db.query("UPDATE workspace SET logo_url = ? WHERE id = 1").run("/api/uploads/" + logo);

        await sweepGuestUploads();
        assert.equal(existsSync(path(unused)), true);
        await age();
        await sweepGuestUploads();
        assert.deepEqual([unused, posted, logo, staff].map((file) => existsSync(path(file))), [false, true, true, true]);
        assert.equal((await db.query("SELECT name FROM guest_uploads").all()).length, 0);

        await db.query("INSERT INTO guest_uploads (name, bytes, created_at) VALUES ('full.png', ?, ?)")
          .run(GUEST_UPLOAD_QUOTA, Math.floor(Date.now() / 1000));
        assert.equal((await upload()).status, 429);
        assert.equal((await upload({ Cookie: cookie })).status, 201);
      `);
    } finally {
      if (previous === undefined) delete process.env.DATA_DIR;
      else process.env.DATA_DIR = previous;
      rmSync(work, { recursive: true, force: true });
    }
  },
);
