import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";

export async function withDatabase(script: string) {
  const admin = new SQL(process.env.TEST_DATABASE_URL!);
  const schema = `fixture_${randomUUID().replaceAll("-", "")}`;
  await admin.unsafe(`CREATE SCHEMA ${schema}`);
  try {
    const url = new URL(process.env.TEST_DATABASE_URL!);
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
        env: { ...process.env, DATABASE_URL: url.toString() },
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
