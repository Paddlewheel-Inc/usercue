import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";

const databaseUrl = process.env.TEST_DATABASE_URL;

const prelude = `
const { db, initDb } = await import("./apps/server/src/db.ts");
const { app } = await import("./apps/server/src/app.ts");
const { sessionKey } = await import("./apps/server/src/secret.ts");
const { ownerRoleId, staffRoleId, initRoles } = await import("./apps/server/src/roles.ts");
const { resetPlanCache } = await import("./apps/server/src/entitlements.ts");
const { writeFileSync, utimesSync, mkdirSync } = await import("node:fs");
const { join } = await import("node:path");
await initDb();
await initRoles();
const addUser = db.query("INSERT INTO users (name, email, role_id) VALUES (?, ?, ?) RETURNING id");
const addRole = db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING");
const addSession = db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)");
async function person(name, roleId) {
  const user = await addUser.get(name, name.toLowerCase() + "@example.test", roleId);
  await addRole.run(user.id, roleId);
  const token = "token-" + name;
  await addSession.run(sessionKey(token), user.id, Math.floor(Date.now() / 1000) + 3600);
  return token;
}
const owner = await person("Owner", await ownerRoleId());
const staff = await person("Staff", await staffRoleId());
const call = async (token, method, path, body) => {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Cookie = "sid=" + token;
  const res = await app.request("/api" + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, type: res.headers.get("content-type") };
};
let tick = 1;
const setPlan = (plan) => {
  writeFileSync(process.env.USERCUE_PLAN_FILE, JSON.stringify({ plan, setupKey: "ABCD-EFGH" }));
  const when = new Date(Date.now() + tick++ * 1000);
  utimesSync(process.env.USERCUE_PLAN_FILE, when, when);
  resetPlanCache();
};
const uploads = join(process.env.DATA_DIR, "uploads");
mkdirSync(uploads, { recursive: true });
`;

async function run(body: string): Promise<Record<string, unknown>> {
  const admin = new SQL(databaseUrl as string);
  const schema = `custom_${randomUUID().replaceAll("-", "")}`;
  const dataDir = await mkdtemp(join(tmpdir(), "usercue-custom-"));
  await admin.unsafe(`CREATE SCHEMA ${schema}`);
  try {
    const url = new URL(databaseUrl as string);
    url.searchParams.set("options", `-csearch_path=${schema}`);
    const child = Bun.spawn([process.execPath, "-e", `${prelude}\n${body}\nprocess.exit(0);`], {
      cwd: fileURLToPath(new URL("../../..", import.meta.url)),
      env: {
        ...process.env,
        DATABASE_URL: url.toString(),
        DATA_DIR: dataDir,
        USERCUE_PLAN_FILE: join(dataDir, "plan.json"),
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = await new Response(child.stdout).text();
    const error = await new Response(child.stderr).text();
    if ((await child.exited) !== 0) throw new Error(`Script failed: ${error}`);
    const last = output.trim().split("\n").pop() ?? "{}";
    return JSON.parse(last);
  } finally {
    await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
    await rm(dataDir, { recursive: true, force: true });
  }
}

test.skipIf(!databaseUrl)("only plans that include it can hide the branding", async () => {
  const result = await run(`
setPlan("free");
const freeSave = await call(owner, "PATCH", "/customize/branding", { hidden: true });
const freeSite = await call(null, "GET", "/customize/site");
const staffSave = await call(staff, "PATCH", "/customize/branding", { hidden: false });
setPlan("paid");
const paidSave = await call(owner, "PATCH", "/customize/branding", { hidden: true });
const paidSite = await call(null, "GET", "/customize/site");
setPlan("free");
const downgraded = await call(null, "GET", "/customize/site");
const downgradedSettings = await call(owner, "GET", "/customize/branding");
const turnOff = await call(owner, "PATCH", "/customize/branding", { hidden: false });
console.log(JSON.stringify({
  freeSave: freeSave.status,
  freeHidden: freeSite.json.hideBranding,
  staffSave: staffSave.status,
  paidSave: paidSave.status,
  paidHidden: paidSite.json.hideBranding,
  downgradedHidden: downgraded.json.hideBranding,
  downgradedRequested: downgradedSettings.json.requested,
  downgradedAllowed: downgradedSettings.json.allowed,
  turnOff: turnOff.status,
}));
`);
  expect(result).toEqual({
    freeSave: 403,
    freeHidden: false,
    staffSave: 403,
    paidSave: 200,
    paidHidden: true,
    downgradedHidden: false,
    downgradedRequested: true,
    downgradedAllowed: false,
    turnOff: 200,
  });
});

test.skipIf(!databaseUrl)("serves a manifest and resized app icons from a square png", async () => {
  const result = await run(`
const { Resvg } = await import("@resvg/resvg-js");
const { pngSize } = await import("./apps/server/src/appIcon.ts");
const png = (w, h) => new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><rect width="100%" height="100%" fill="#f00"/></svg>').render().asPng();
writeFileSync(join(uploads, "squareicon000001.png"), png(256, 256));
writeFileSync(join(uploads, "wideicon00000001.png"), png(400, 200));
writeFileSync(join(uploads, "tinyicon00000001.png"), png(64, 64));
writeFileSync(join(uploads, "fakeicon00000001.png"), "not a png");
const before = await call(null, "GET", "/customize/manifest.webmanifest");
const fallback = await app.request("/api/customize/app-icon/192.png");
const wide = await call(owner, "PUT", "/customize/app-icon", { url: "/api/uploads/wideicon00000001.png" });
const tiny = await call(owner, "PUT", "/customize/app-icon", { url: "/api/uploads/tinyicon00000001.png" });
const fake = await call(owner, "PUT", "/customize/app-icon", { url: "/api/uploads/fakeicon00000001.png" });
const svg = await call(owner, "PUT", "/customize/app-icon", { url: "/api/uploads/squareicon000001.svg" });
const staffSave = await call(staff, "PUT", "/customize/app-icon", { url: "/api/uploads/squareicon000001.png" });
const saved = await call(owner, "PUT", "/customize/app-icon", { url: "/api/uploads/squareicon000001.png" });
const after = await call(null, "GET", "/customize/manifest.webmanifest");
const icon = await app.request("/api/customize/app-icon/512.png?v=" + saved.json.version);
const touch = await app.request("/api/customize/app-icon/180.png");
const bad = await app.request("/api/customize/app-icon/64.png");
const big = pngSize(new Uint8Array(await icon.arrayBuffer()));
const small = pngSize(new Uint8Array(await touch.arrayBuffer()));
console.log(JSON.stringify({
  beforeName: before.json.name,
  beforeIcon: before.json.icons[0].src,
  beforeType: before.type,
  fallback: [fallback.status, fallback.headers.get("location")],
  wide: wide.status,
  tiny: tiny.status,
  fake: fake.status,
  svg: svg.status,
  staffSave: staffSave.status,
  saved: saved.status,
  afterIcons: after.json.icons.map((item) => item.src.split("?")[0]),
  big,
  bigCache: icon.headers.get("cache-control"),
  small,
  bad: bad.status,
}));
`);
  expect(result).toEqual({
    beforeName: "UserCue",
    beforeIcon: "/pwa-192x192.png",
    beforeType: "application/manifest+json; charset=utf-8",
    fallback: [302, "/pwa-192x192.png"],
    wide: 400,
    tiny: 400,
    fake: 400,
    svg: 400,
    staffSave: 403,
    saved: 200,
    afterIcons: ["/api/customize/app-icon/192.png", "/api/customize/app-icon/512.png"],
    big: { width: 512, height: 512 },
    bigCache: "public, max-age=31536000, immutable",
    small: { width: 180, height: 180 },
    bad: 404,
  });
});
