import { relative } from "node:path";
import { serveStatic } from "@hono/bun";
import { MAX_REQUEST_BYTES } from "@usercue/shared";
import type { Context } from "hono";
import { app } from "./app";
import { cacheHashedAssets } from "./assetCache";
import { limitBodies } from "./bodyLimit";
import { initDb } from "./db";
import { env } from "./env";
import { startJobs } from "./jobs";
import { liveSocket, serveLive } from "./live";
import { maintenanceState } from "./maintenance";
import { redirectTarget } from "./merge";
import { publicOrigin } from "./oauth";
import {
  entryMeta,
  injectAccent,
  injectMeta,
  metaTags,
  ogEntry,
  ogPost,
  postMeta,
  routeTitle,
  siteMeta,
} from "./og";
import { loadSeenOrigin } from "./origin";
import { recoverRestore } from "./restoreFiles";
import { initRoles } from "./roles";
import { warnUnreadableSecrets } from "./savedSecrets";
import { isPublicPost } from "./visibility";
import { changelogFlags, workspaceAccent, workspaceBranding } from "./workspace";

await initDb();
await recoverRestore();
await initRoles();
await loadSeenOrigin();
startJobs();
void warnUnreadableSecrets();

if (env.production) {
  const root = relative(process.cwd(), `${import.meta.dir}/../../web/dist`);
  const indexPath = `${import.meta.dir}/../../web/dist/index.html`;
  let baseHtml: string | null = null;
  const shell = async () => {
    baseHtml ??= await Bun.file(indexPath).text();
    return injectAccent(baseHtml, await workspaceAccent());
  };

  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

  const page = async (c: Context) => {
    const branding = await workspaceBranding();
    const title = await routeTitle(c.req.path);
    const tags = metaTags(siteMeta(publicOrigin(c), c.req.path, branding, title));
    return c.html(injectMeta(await shell(), tags), 200, { "Cache-Control": "no-cache" });
  };

  app.get("/", page);

  app.get("/post/:id", async (c) => {
    if ((await maintenanceState()).enabled) return page(c);
    const base = await shell();
    const id = Number(c.req.param("id"));
    const post = Number.isInteger(id) ? await ogPost.get(id) : null;
    if (!post) {
      const target = Number.isInteger(id) ? await redirectTarget(id) : null;
      return target && (await isPublicPost(target)) ? c.redirect(`/post/${target}`, 301) : page(c);
    }
    const tags = metaTags(postMeta(publicOrigin(c), post, await workspaceBranding()));
    return c.html(injectMeta(base, tags), 200, { "Cache-Control": "public, max-age=60" });
  });

  app.get("/changelog/:id", async (c) => {
    if ((await maintenanceState()).enabled) return page(c);
    const base = await shell();
    const id = Number(c.req.param("id"));
    const entry = Number.isInteger(id) ? await ogEntry.get(id) : null;
    if (!entry || !(await changelogFlags()).enabled) return page(c);
    const tags = metaTags(entryMeta(publicOrigin(c), entry, await workspaceBranding()));
    return c.html(injectMeta(base, tags), 200, { "Cache-Control": "public, max-age=60" });
  });

  for (const path of ["/sw.js", "/registerSW.js", "/index.html"]) {
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "no-cache");
    });
  }

  app.use("*", serveStatic({ root, precompressed: true, onFound: cacheHashedAssets }));
  app.get("*", page);
}

if (env.production) {
  console.log(`usercue listening on http://localhost:${env.port}`);
} else {
  console.log(`usercue app  http://localhost:5173`);
  console.log(`usercue api  http://localhost:${env.port}`);
}

export default {
  port: env.port,
  maxRequestBodySize: Math.max(MAX_REQUEST_BYTES, env.restoreMaxBytes),
  fetch: limitBodies(serveLive(app.fetch), {
    normal: MAX_REQUEST_BYTES,
    large: env.restoreMaxBytes,
  }),
  websocket: liveSocket,
};
