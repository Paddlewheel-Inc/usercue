import type { Context } from "hono";

export function cacheHashedAssets(_path: string, c: Context) {
  if (c.req.path.startsWith("/assets/")) {
    c.header("Cache-Control", "public, max-age=31536000, immutable");
  }
}
