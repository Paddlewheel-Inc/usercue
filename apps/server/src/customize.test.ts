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

test.skipIf(!databaseUrl)(
  "keeps a raster icon library for statuses, boards, and roles",
  async () => {
    const result = await run(`
const { memberRoleId } = await import("./apps/server/src/roles.ts");
const member = await person("Member", await memberRoleId());
const { Resvg } = await import("@resvg/resvg-js");
const icon = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="12" fill="#0a0"/></svg>').render().asPng();
writeFileSync(join(uploads, "goodicon00000001.png"), icon);
writeFileSync(join(uploads, "badicon000000001.png"), "<svg></svg>");
writeFileSync(join(uploads, "vectoricon000001.svg"), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
writeFileSync(join(uploads, "hugeicon00000001.png"), Buffer.concat([Buffer.from(icon), Buffer.alloc(300000)]));
const url = "/api/uploads/goodicon00000001.png";
const memberAdd = await call(member, "POST", "/icons", { name: "Leaf", url });
const svg = await call(owner, "POST", "/icons", { name: "Vector", url: "/api/uploads/vectoricon000001.svg" });
const fake = await call(owner, "POST", "/icons", { name: "Fake", url: "/api/uploads/badicon000000001.png" });
const huge = await call(owner, "POST", "/icons", { name: "Huge", url: "/api/uploads/hugeicon00000001.png" });
const unknownStatus = await call(owner, "PATCH", "/workflow/planned", { name: "Planned", icon: url, color: "#0ea5e9" });
const added = await call(staff, "POST", "/icons", { name: "Leaf", url });
const again = await call(owner, "POST", "/icons", { name: "Leaf again", url });
const memberList = await call(member, "GET", "/icons");
const list = await call(owner, "GET", "/icons");
const status = await call(owner, "PATCH", "/workflow/planned", { name: "Planned", icon: url, color: "#0ea5e9" });
await call(owner, "POST", "/boards", { name: "Ideas" });
const boardIcon = await call(staff, "PUT", "/icons/boards/ideas", { icon: url });
const builtinBoard = await call(staff, "PUT", "/icons/boards/ideas", { icon: "rocket" });
const badBoard = await call(staff, "PUT", "/icons/boards/ideas", { icon: "/api/uploads/vectoricon000001.svg" });
await call(staff, "PUT", "/icons/boards/ideas", { icon: url });
const boards = await call(null, "GET", "/boards");
await db.query("UPDATE roles SET icon_url = ? WHERE key = 'staff'").run(url);
const deleted = await call(owner, "DELETE", "/icons/" + added.json.id);
const workflow = await call(null, "GET", "/workflow");
const afterBoards = await call(null, "GET", "/boards");
const role = await db.query("SELECT icon_url FROM roles WHERE key = 'staff'").get();
console.log(JSON.stringify({
  memberAdd: memberAdd.status,
  svg: svg.status,
  fake: fake.status,
  huge: huge.status,
  unknownStatus: unknownStatus.status,
  added: added.status,
  again: again.status,
  memberList: memberList.status,
  listed: list.json.map((item) => item.name),
  status: [status.status, status.json.icon],
  boardIcon: boardIcon.status,
  builtinBoard: builtinBoard.json.icon,
  badBoard: badBoard.status,
  boardListed: boards.json.find((board) => board.slug === "ideas").icon,
  deleted: deleted.status,
  statusAfter: workflow.json.find((item) => item.id === "planned").icon,
  boardAfter: afterBoards.json.find((board) => board.slug === "ideas").icon,
  roleAfter: role.icon_url,
}));
`);
    expect(result).toEqual({
      memberAdd: 403,
      svg: 400,
      fake: 400,
      huge: 400,
      unknownStatus: 400,
      added: 201,
      again: 409,
      memberList: 403,
      listed: ["Leaf"],
      status: [200, "/api/uploads/goodicon00000001.png"],
      boardIcon: 200,
      builtinBoard: "rocket",
      badBoard: 400,
      boardListed: "/api/uploads/goodicon00000001.png",
      deleted: 200,
      statusAfter: "default",
      boardAfter: "",
      roleAfter: "",
    });
  },
);

test.skipIf(!databaseUrl)("adds public and staff links with safe addresses only", async () => {
  const result = await run(`
const { memberRoleId } = await import("./apps/server/src/roles.ts");
const member = await person("Member", await memberRoleId());
const js = await call(owner, "POST", "/links", { label: "Bad", url: "javascript:alert(1)", placement: "public" });
const data = await call(owner, "POST", "/links", { label: "Bad", url: "data:text/html,hi", placement: "public" });
const creds = await call(owner, "POST", "/links", { label: "Bad", url: "https://user:pass@example.com", placement: "public" });
const relative = await call(owner, "POST", "/links", { label: "Bad", url: "/admin", placement: "public" });
const badIcon = await call(owner, "POST", "/links", { label: "Bad", url: "https://example.com", icon: "/api/uploads/nothere000000001.png", placement: "public" });
const staffAdd = await call(staff, "POST", "/links", { label: "Docs", url: "https://docs.example.com", placement: "public" });
const docs = await call(owner, "POST", "/links", { label: "Docs", url: "https://docs.example.com", icon: "rocket", placement: "public" });
const wiki = await call(owner, "POST", "/links", { label: "Wiki", url: "http://wiki.example.com/team", placement: "staff" });
const badPatch = await call(owner, "PATCH", "/links/" + docs.json.id, { url: "vbscript:x" });
const renamed = await call(owner, "PATCH", "/links/" + docs.json.id, { label: "Help" });
const reorderBad = await call(owner, "PUT", "/links/order", { ids: [wiki.json.id] });
const reordered = await call(owner, "PUT", "/links/order", { ids: [wiki.json.id, docs.json.id] });
const visitor = await call(null, "GET", "/links");
const memberView = await call(member, "GET", "/links");
const staffView = await call(staff, "GET", "/links");
const memberManage = await call(member, "GET", "/links/manage");
const removed = await call(owner, "DELETE", "/links/" + wiki.json.id);
const afterDelete = await call(staff, "GET", "/links");
console.log(JSON.stringify({
  js: js.status,
  data: data.status,
  creds: creds.status,
  relative: relative.status,
  badIcon: badIcon.status,
  staffAdd: staffAdd.status,
  docs: [docs.status, docs.json.icon, docs.json.placement],
  wiki: wiki.status,
  badPatch: badPatch.status,
  renamed: renamed.json.label,
  reorderBad: reorderBad.status,
  reordered: reordered.json.map((link) => link.label),
  visitor: visitor.json.map((link) => link.label),
  memberView: memberView.json.map((link) => link.label),
  staffView: staffView.json.map((link) => link.label),
  memberManage: memberManage.status,
  removed: removed.status,
  afterDelete: afterDelete.json.map((link) => link.label),
}));
`);
  expect(result).toEqual({
    js: 400,
    data: 400,
    creds: 400,
    relative: 400,
    badIcon: 400,
    staffAdd: 403,
    docs: [201, "rocket", "public"],
    wiki: 201,
    badPatch: 400,
    renamed: "Help",
    reorderBad: 400,
    reordered: ["Wiki", "Help"],
    visitor: ["Help"],
    memberView: ["Help"],
    staffView: ["Wiki", "Help"],
    memberManage: 403,
    removed: 200,
    afterDelete: ["Help"],
  });
});

test.skipIf(!databaseUrl)(
  "custom CSS needs a plan that includes it and loads as a stylesheet",
  async () => {
    const result = await run(`
const css = ".uc-header { border-bottom: 1px solid red; }\\n/* </style><script>alert(1)</script> */";
setPlan("free");
const freeSave = await call(owner, "PUT", "/customize/css", { css });
const freeClear = await call(owner, "PUT", "/customize/css", { css: "" });
const staffSave = await call(staff, "PUT", "/customize/css", { css });
setPlan("paid");
const paidSave = await call(owner, "PUT", "/customize/css", { css: "  " + css + "\\u0000  " });
const sheet = await call(null, "GET", "/customize/custom.css?v=" + paidSave.json.version);
const me = await call(null, "GET", "/auth/me");
const tooLong = await call(owner, "PUT", "/customize/css", { css: "a".repeat(20001) });
setPlan("free");
const downgraded = await call(null, "GET", "/customize/custom.css");
const downgradedMe = await call(null, "GET", "/auth/me");
const downgradedSettings = await call(owner, "GET", "/customize/css");
const audit = await db.query("SELECT summary FROM audit_log ORDER BY id DESC LIMIT 1").get();
console.log(JSON.stringify({
  freeSave: freeSave.status,
  freeClear: freeClear.status,
  staffSave: staffSave.status,
  paidSave: paidSave.status,
  saved: paidSave.json.css === css,
  version: /^[0-9a-f]{16}$/.test(paidSave.json.version),
  sheet: sheet.text === css,
  sheetType: sheet.type,
  meVersion: me.json.customCss === paidSave.json.version,
  tooLong: tooLong.status,
  downgradedSheet: downgraded.text,
  downgradedMe: downgradedMe.json.customCss,
  downgradedKept: downgradedSettings.json.css === css,
  downgradedAllowed: downgradedSettings.json.allowed,
  audit: audit.summary,
}));
`);
    expect(result).toEqual({
      freeSave: 403,
      freeClear: 200,
      staffSave: 403,
      paidSave: 200,
      saved: true,
      version: true,
      sheet: true,
      sheetType: "text/css; charset=utf-8",
      meVersion: true,
      tooLong: 400,
      downgradedSheet: "",
      downgradedMe: null,
      downgradedKept: true,
      downgradedAllowed: false,
      audit: "Changed the custom CSS",
    });
  },
);

test.skipIf(!databaseUrl)(
  "the seasonal theme is off until someone with branding turns it on",
  async () => {
    const result = await run(`
const before = await call(null, "GET", "/auth/me");
const guest = await call(null, "PUT", "/customize/season", { theme: "christmas", hats: true, effects: true });
const staffSave = await call(staff, "PUT", "/customize/season", { theme: "christmas", hats: true, effects: true });
const unknown = await call(owner, "PUT", "/customize/season", { theme: "summer", hats: true, effects: true });
const saved = await call(owner, "PUT", "/customize/season", { theme: "auto", hats: false, effects: true });
const after = await call(null, "GET", "/auth/me");
const audit = await db.query("SELECT summary FROM audit_log ORDER BY id DESC LIMIT 1").get();
console.log(JSON.stringify({
  before: before.json.season,
  guest: guest.status,
  staffSave: staffSave.status,
  unknown: unknown.status,
  saved: saved.json,
  after: after.json.season,
  audit: audit.summary,
}));
`);
    expect(result).toEqual({
      before: { theme: "off", hats: true, effects: true },
      guest: 401,
      staffSave: 403,
      unknown: 400,
      saved: { theme: "auto", hats: false, effects: true },
      after: { theme: "auto", hats: false, effects: true },
      audit: "Set the seasonal theme to Automatic (falling effects)",
    });
  },
);
