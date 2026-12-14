import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";

const databaseUrl = process.env.TEST_DATABASE_URL;

const script = `
const { db, initDb } = await import("./apps/server/src/db.ts");
const { app } = await import("./apps/server/src/app.ts");
const { hashSecret } = await import("./apps/server/src/secret.ts");
const { ownerRoleId } = await import("./apps/server/src/roles.ts");
await initDb();
const owner = await db.query("INSERT INTO users (name, email, role_id) VALUES ('Owner', 'owner@example.test', ?) RETURNING id").get(await ownerRoleId());
await db.query("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?) ON CONFLICT DO NOTHING").run(owner.id, await ownerRoleId());
const addKey = db.query("INSERT INTO api_keys (user_id, name, key_hash, prefix, permissions) VALUES (?, 'Test', ?, 'uc_', ?)");
await addKey.run(owner.id, hashSecret("uc_boards"), '["dashboard","manage_boards","manage_settings"]');
await addKey.run(owner.id, hashSecret("uc_team"), '["dashboard"]');
await db.query("INSERT INTO boards (slug, name) VALUES ('bugs', 'Bugs'), ('ideas', 'Ideas') ON CONFLICT DO NOTHING").run();
const boardIds = Object.fromEntries((await db.query("SELECT id, slug FROM boards").all()).map((b) => [b.slug, b.id]));
let ip = 0;
const send = (key, method, path, body) => {
  const headers = { "Content-Type": "application/json", "X-Forwarded-For": "10.0.0." + (++ip) };
  if (key) headers.Authorization = "Bearer " + key;
  return app.request(path, { method, headers, body: body && JSON.stringify(body) });
};
const json = async (res) => ({ status: res.status, body: await res.json() });

const out = {};
out.plainDefault = await json(await send(null, "GET", "/api/boards/ideas/form"));
out.refused = (await send("uc_team", "PUT", "/api/v1/boards/bugs/form", { template: "", form: false, titlePattern: "", requirements: { titleMin: 0, titleMax: 0, bodyMin: 0, bodyMax: 0 }, fields: [] })).status;
out.badSelect = await json(await send("uc_boards", "PUT", "/api/v1/boards/bugs/form", {
  template: "", form: false, titlePattern: "",
  requirements: { titleMin: 0, titleMax: 0, bodyMin: 0, bodyMax: 0 },
  fields: [{ kind: "select", label: "Area", options: ["Only"] }],
}));
const saved = await json(await send("uc_boards", "PUT", "/api/v1/boards/bugs/form", {
  template: "### Steps to reproduce\\n\\n1. ",
  form: false,
  titlePattern: "",
  requirements: { titleMin: 10, titleMax: 60, bodyMin: 5, bodyMax: 0 },
  fields: [
    { kind: "short_text", label: "Version", help: "Which version?", required: true },
    { kind: "select", label: "Area", options: ["Web", "Mobile"] },
    { kind: "number", label: "Users affected" },
    { kind: "checkbox", label: "Blocking" },
    { kind: "url", label: "Screenshot" },
  ],
}));
out.savedStatus = saved.status;
out.savedTemplate = saved.body.template;
const ids = Object.fromEntries(saved.body.fields.map((f) => [f.label, String(f.id)]));
const post = (body) => send(null, "POST", "/api/posts", { board: "bugs", name: "Guest", ...body });
out.missingRequired = await json(await post({ title: "Crash on the login page", body: "<p>It crashes</p>" }));
out.shortTitle = await json(await post({ title: "Crash", body: "<p>It crashes</p>", fields: { [ids.Version]: "1.2" } }));
out.shortBody = await json(await post({ title: "Crash on the login page", body: "<p>No</p>", fields: { [ids.Version]: "1.2" } }));
out.badOption = await json(await post({ title: "Crash on the login page", body: "<p>It crashes</p>", fields: { [ids.Version]: "1.2", [ids.Area]: "Desktop" } }));
out.badUrl = await json(await post({ title: "Crash on the login page", body: "<p>It crashes</p>", fields: { [ids.Version]: "1.2", [ids.Screenshot]: "javascript:alert(1)" } }));
out.unknownField = await json(await post({ title: "Crash on the login page", body: "<p>It crashes</p>", fields: { "999999": "x", [ids.Version]: "1.2" } }));
const created = await json(await post({
  title: "Crash on the login page",
  body: "<p>It crashes</p>",
  fields: { [ids.Version]: "1.2", [ids.Area]: "Web", [ids["Users affected"]]: "40", [ids.Blocking]: true, [ids.Screenshot]: "" },
}));
out.created = { status: created.status, fields: created.body.fields };
out.staffSkips = (await send("uc_boards", "POST", "/api/v1/posts", { board: "bugs", title: "Short", body: "" })).status;
out.plainBoard = (await post({ board: "ideas", title: "Dark mode", body: "" })).status;
out.detail = (await json(await send(null, "GET", "/api/posts/" + created.body.id))).body.fields.length;
out.publicSearch = (await json(await send(null, "GET", "/api/posts?board=bugs&q=Mobile"))).body.length;
await post({ title: "Second crash on launch", body: "<p>Again it crashes</p>", fields: { [ids.Version]: "1.3", [ids.Area]: "Mobile" } });
out.publicSearch = (await json(await send(null, "GET", "/api/posts?board=bugs&q=Mobile"))).body.length;
out.staffSearch = (await json(await send("uc_team", "GET", "/api/v1/posts?board=bugs&q=Mobile"))).body.length;

await send("uc_boards", "PUT", "/api/v1/boards/bugs/form", {
  template: "**Version:** {Version}\\n\\n{Details}",
  form: true,
  titlePattern: "{Area} bug in {Version}",
  requirements: { titleMin: 0, titleMax: 0, bodyMin: 50, bodyMax: 0 },
  fields: [
    { id: Number(ids.Version), kind: "short_text", label: "Version", required: true },
    { id: Number(ids.Area), kind: "select", label: "Area", options: ["Web", "Mobile"], required: true },
    { kind: "long_text", label: "Details" },
  ],
});
const form = (await json(await send(null, "GET", "/api/boards/bugs/form"))).body;
const details = String(form.fields.find((f) => f.label === "Details").id);
const built = await json(await post({ fields: { [ids.Version]: "2.0", [ids.Area]: "Web", [details]: "<b>bold</b> text" } }));
out.built = { status: built.status, title: built.body.title, body: built.body.body, fields: built.body.fields.length };
out.keptValues = (await json(await send(null, "GET", "/api/posts/" + created.body.id))).body.fields.map((f) => f.label);

const rule = { body: await db.query("INSERT INTO suggestion_rules (title, board_id) VALUES ('Search first', ?) RETURNING id").get(boardIds.ideas) };
const listed = (await json(await send(null, "GET", "/api/rules"))).body;
out.ruleBoard = listed[0].boardId === boardIds.ideas;
out.ruleOtherBoard = (await post({ fields: { [ids.Version]: "2.1", [ids.Area]: "Web" } })).status;
out.ruleOwnBoard = (await post({ board: "ideas", title: "Another idea", body: "" })).status;
out.ruleAccepted = (await post({ board: "ideas", title: "Another idea", body: "", acceptedRuleIds: [rule.body.id] })).status;

await send("uc_boards", "PUT", "/api/v1/boards/ideas/form", {
  template: "### What happens?", form: false, titlePattern: "",
  requirements: { titleMin: 0, titleMax: 0, bodyMin: 0, bodyMax: 0, bodyRequired: true },
  fields: [],
});
out.requiredSaved = (await json(await send(null, "GET", "/api/boards/ideas/form"))).body.requirements.bodyRequired;
const idea = (body) => post({ board: "ideas", title: "Needs a description", acceptedRuleIds: [rule.body.id], body });
out.requiredEmpty = await json(await idea(""));
out.requiredTemplateOnly = (await idea("<h3>What happens?</h3>")).status;
out.requiredImage = (await idea('<p><img src="/api/uploads/shot.png"></p>')).status;
out.requiredWritten = (await idea("<p>It happens on every launch</p>")).status;
out.requiredStaffSkips = (await send("uc_boards", "POST", "/api/v1/posts", { board: "ideas", title: "Staff idea", body: "" })).status;
console.log(JSON.stringify(out));
process.exit(0);
`;

test.skipIf(!databaseUrl)("board fields, templates, forms, and requirements", async () => {
  const admin = new SQL(databaseUrl!);
  const schema = `forms_${randomUUID().replaceAll("-", "")}`;
  await admin.unsafe(`CREATE SCHEMA ${schema}`);
  try {
    const url = new URL(databaseUrl!);
    url.searchParams.set("options", `-csearch_path=${schema}`);
    const child = Bun.spawn([process.execPath, "-e", script], {
      cwd: fileURLToPath(new URL("../../..", import.meta.url)),
      env: { ...process.env, DATABASE_URL: url.toString(), TRUSTED_PROXY_IPS: "" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = await new Response(child.stdout).text();
    const error = await new Response(child.stderr).text();
    if ((await child.exited) !== 0) throw new Error(`Board form script failed: ${error}`);
    const out = JSON.parse(output.trim().split("\n").at(-1) ?? "{}");
    expect(out.plainDefault).toMatchObject({
      status: 200,
      body: {
        template: "",
        form: false,
        titlePattern: "",
        fields: [],
        requirements: { titleMin: 0, titleMax: 0, bodyMin: 0, bodyMax: 0, bodyRequired: false },
      },
    });
    expect(out.refused).toBe(403);
    expect(out.badSelect.status).toBe(400);
    expect(out.savedStatus).toBe(200);
    expect(out.savedTemplate).toBe("### Steps to reproduce\n\n1.");
    expect(out.missingRequired).toEqual({ status: 400, body: { error: "Version is required." } });
    expect(out.shortTitle.body.error).toBe("The title needs at least 10 characters.");
    expect(out.shortBody.body.error).toBe("The description needs at least 5 characters.");
    expect(out.badOption.body.error).toBe("Choose an option for Area.");
    expect(out.badUrl.status).toBe(400);
    expect(out.unknownField.body.error).toBe("Unknown field.");
    expect(out.created.status).toBe(201);
    expect(
      out.created.fields.map((f: { label: string; value: unknown }) => [f.label, f.value]),
    ).toEqual([
      ["Version", "1.2"],
      ["Area", "Web"],
      ["Users affected", 40],
      ["Blocking", true],
    ]);
    expect(out.staffSkips).toBe(201);
    expect(out.plainBoard).toBe(201);
    expect(out.detail).toBe(4);
    expect(out.publicSearch).toBe(0);
    expect(out.staffSearch).toBe(1);
    expect(out.built.status).toBe(201);
    expect(out.built.title).toBe("Web bug in 2.0");
    expect(out.built.body).toContain("<b>Version:</b> 2.0");
    expect(out.built.body).toContain("&lt;b&gt;bold&lt;/b&gt; text");
    expect(out.built.fields).toBe(3);
    expect(out.keptValues).toEqual(["Version", "Area"]);
    expect(out.ruleBoard).toBe(true);
    expect(out.ruleOtherBoard).toBe(201);
    expect(out.ruleOwnBoard).toBe(400);
    expect(out.ruleAccepted).toBe(201);
    expect(out.requiredSaved).toBe(true);
    expect(out.requiredEmpty).toEqual({
      status: 400,
      body: { error: "The description needs some text or an image." },
    });
    expect(out.requiredTemplateOnly).toBe(400);
    expect(out.requiredImage).toBe(201);
    expect(out.requiredWritten).toBe(201);
    expect(out.requiredStaffSkips).toBe(201);
  } finally {
    await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});
