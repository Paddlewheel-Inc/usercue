import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { serveStatic } from "@hono/bun";
import { Hono } from "hono";
import { cacheHashedAssets } from "./assetCache";

const dist = mkdtempSync(join(tmpdir(), "usercue-dist-"));
mkdirSync(join(dist, "assets"));
writeFileSync(join(dist, "assets", "index-AbC123xY.js"), "console.log(1);");
writeFileSync(join(dist, "assets", "index-AbC123xY.js.gz"), Bun.gzipSync("console.log(1);"));
writeFileSync(join(dist, "sw.js"), "self;");
afterAll(() => rmSync(dist, { recursive: true, force: true }));

const app = new Hono()
  .use(
    "*",
    serveStatic({
      root: relative(process.cwd(), dist),
      precompressed: true,
      onFound: cacheHashedAssets,
    }),
  )
  .get("*", (c) => c.html("<div id=root></div>", 200, { "Cache-Control": "no-cache" }));

test("hashed build files are cached for a year", async () => {
  const plain = await app.request("/assets/index-AbC123xY.js");
  expect(plain.status).toBe(200);
  expect(plain.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");

  const zipped = await app.request("/assets/index-AbC123xY.js", {
    headers: { "Accept-Encoding": "gzip" },
  });
  expect(zipped.headers.get("Content-Encoding")).toBe("gzip");
  expect(zipped.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
});

test("a missing build file gets the app page without the long cache", async () => {
  const response = await app.request("/assets/index-Old456zZ.js");
  expect(response.headers.get("Cache-Control")).toBe("no-cache");
});

test("files outside the assets folder keep their own caching", async () => {
  const response = await app.request("/sw.js");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBeNull();
});
