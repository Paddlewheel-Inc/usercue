import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";

const databaseUrl = process.env.TEST_DATABASE_URL;

const script = `
const { db, initDb } = await import("./apps/server/src/db.ts");
const { exportBackup, restoreBackup } = await import("./apps/server/src/backup.ts");
await initDb();
const user = await db.query("INSERT INTO users (name, email) VALUES ('Voter', 'voter@example.test') RETURNING id").get();
const other = await db.query("INSERT INTO users (name, email) VALUES ('Other', 'other@example.test') RETURNING id").get();
const board = await db.query("INSERT INTO boards (slug, name) VALUES ('dupes', 'Dupes') RETURNING id").get();
const post = await db.query("INSERT INTO posts (board_id, title, body, author_name, vote_count) VALUES (?, 'Idea', '', 'Voter', 5) RETURNING id").get(board.id);
const vote = db.query("INSERT INTO votes (post_id, voter_id, user_id, created_at) VALUES (?, ?, ?, ?)");
const seed = async () => {
  await db.query("DELETE FROM votes").run();
  await db.query("UPDATE posts SET vote_count = 5 WHERE id = ?").run(post.id);
  await vote.run(post.id, "phone", user.id, 100);
  await vote.run(post.id, "laptop", user.id, 200);
  await vote.run(post.id, "tablet", user.id, 300);
  await vote.run(post.id, "guest", null, 100);
  await vote.run(post.id, "other", other.id, 100);
};
const read = async () => ({
  count: (await db.query("SELECT vote_count FROM posts WHERE id = ?").get(post.id)).vote_count,
  kept: (await db.query("SELECT voter_id FROM votes WHERE post_id = ? ORDER BY voter_id").all(post.id)).map(row => row.voter_id),
});
await seed();
await initDb();
const afterStart = await read();
await seed();
const { document: backup } = await exportBackup(false);
const restorer = await db.query("INSERT INTO users (name, email) VALUES ('Owner', 'owner@example.test') RETURNING id").get();
await restoreBackup(backup, { userId: restorer.id, replace: true });
const afterRestore = await read();
console.log(JSON.stringify({ afterStart, afterRestore }));
process.exit(0);
`;

test.skipIf(!databaseUrl)("keeps one vote per account when old duplicates are found", async () => {
  const admin = new SQL(databaseUrl!);
  const schema = `dupes_${randomUUID().replaceAll("-", "")}`;
  await admin.unsafe(`CREATE SCHEMA ${schema}`);
  try {
    const url = new URL(databaseUrl!);
    url.searchParams.set("options", `-csearch_path=${schema}`);
    const child = Bun.spawn([process.execPath, "-e", script], {
      cwd: fileURLToPath(new URL("../../..", import.meta.url)),
      env: { ...process.env, DATABASE_URL: url.toString() },
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = await new Response(child.stdout).text();
    const error = await new Response(child.stderr).text();
    if ((await child.exited) !== 0) throw new Error(`Cleanup failed: ${error}`);
    const expected = { count: 3, kept: ["guest", "other", "phone"] };
    expect(JSON.parse(output)).toEqual({ afterStart: expected, afterRestore: expected });
  } finally {
    await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});
