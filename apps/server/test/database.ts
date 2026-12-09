import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";

export const staffSession = `
  import { app } from "./apps/server/src/app";
  import { initRoles } from "./apps/server/src/roles";
  await initRoles();
  const password = crypto.randomUUID();
  const setup = await app.request("/api/auth/setup", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Staff", email: "staff@example.test", password })
  });
  assert.equal(setup.status, 200);
  const cookie = setup.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; ");
  const headers = { Cookie: cookie, "Content-Type": "application/json" };
`;

const UNSET_SERVICES = Object.fromEntries(
  [
    "CAPTCHA_PROVIDER",
    "CAPTCHA_ACTIONS",
    "RECAPTCHA_ACTIONS",
    "RECAPTCHA_SITE_KEY",
    "RECAPTCHA_SECRET_KEY",
    "HCAPTCHA_SITE_KEY",
    "HCAPTCHA_SECRET_KEY",
    "SMTP_HOST",
    "SMTP_USER",
    "SMTP_PASS",
    "SMTP_FROM",
    "POSTBOUND_API_KEY",
    "POSTBOUND_FROM",
  ].map((name) => [name, ""]),
);

export async function withDatabase(script: string) {
  const admin = new SQL(process.env.TEST_DATABASE_URL!);
  const schema = `fixture_${randomUUID().replaceAll("-", "")}`;
  await admin.unsafe(`CREATE SCHEMA ${schema}`);
  try {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    url.searchParams.set("application_name", schema);
    url.searchParams.set("options", `-csearch_path=${schema}`);
    const child = Bun.spawn(
      [
        process.execPath,
        "-e",
        `
      import assert from "node:assert/strict";
      import { db, initDb } from "./apps/server/src/db";
      await initDb();
      ${script}
      process.exit(0);`,
      ],
      {
        cwd: fileURLToPath(new URL("../../..", import.meta.url)),
        env: { ...process.env, ...UNSET_SERVICES, DATABASE_URL: url.toString() },
        stdout: "ignore",
        stderr: "pipe",
      },
    );
    const error = await new Response(child.stderr).text();
    if ((await child.exited) !== 0) throw new Error(error);
  } finally {
    await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
}
