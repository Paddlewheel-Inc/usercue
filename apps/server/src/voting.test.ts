import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";

const databaseUrl = process.env.TEST_DATABASE_URL;

const script = `
const { db, initDb } = await import("./apps/server/src/db.ts");
const { claimVotes, hasVoted, toggleVote } = await import("./apps/server/src/voting.ts");
await initDb();
const user = await db.query("INSERT INTO users (name, email) VALUES ('Voter', 'voter@example.test') RETURNING id").get();
const board = await db.query("INSERT INTO boards (slug, name) VALUES ('votes', 'Votes') RETURNING id").get();
const post = await db.query("INSERT INTO posts (board_id, title, body, author_name) VALUES (?, 'Idea', '', 'Voter') RETURNING id").get(board.id);
await toggleVote(post.id, "phone", null);
await claimVotes("phone", user.id);
const seen = await hasVoted(post.id, "laptop", user.id);
const removed = await toggleVote(post.id, "laptop", user.id);
const added = await toggleVote(post.id, "laptop", user.id);
const other = await db.query("INSERT INTO posts (board_id, title, body, author_name) VALUES (?, 'Other', '', 'Voter') RETURNING id").get(board.id);
await toggleVote(other.id, "tablet", null);
await toggleVote(other.id, "watch", null);
await Promise.all([claimVotes("tablet", user.id), claimVotes("watch", user.id)]);
const claimed = await db.query("SELECT COUNT(*)::int AS n FROM votes WHERE post_id = ? AND user_id = ?").get(other.id, user.id);
console.log(JSON.stringify({ seen, removed: removed.voteCount, added: added.voteCount, claimed: claimed.n }));
process.exit(0);
`;

test.skipIf(!databaseUrl)("counts one vote per account across devices", async () => {
  const admin = new SQL(databaseUrl!);
  const schema = `votes_${randomUUID().replaceAll("-", "")}`;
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
    if ((await child.exited) !== 0) throw new Error(`Voting failed: ${error}`);
    expect(JSON.parse(output)).toEqual({ seen: true, removed: 0, added: 1, claimed: 1 });
  } finally {
    await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});
