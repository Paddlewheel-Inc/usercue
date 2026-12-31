import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { staffSession, withDatabase } from "../test/database";
import { createZip, isZip, readZip } from "./zip";

test("zip archives round trip", () => {
  const text = new TextEncoder().encode("hello ".repeat(200));
  const binary = crypto.getRandomValues(new Uint8Array(300));
  const zip = createZip([
    { name: "backup.json", data: text },
    { name: "uploads/a.png", data: binary },
  ]);
  expect(isZip(zip)).toBe(true);
  const files = readZip(zip, 10_000);
  expect(files.map((file) => file.name)).toEqual(["backup.json", "uploads/a.png"]);
  expect(Buffer.from(files[0]!.data).equals(Buffer.from(text))).toBe(true);
  expect(Buffer.from(files[1]!.data).equals(Buffer.from(binary))).toBe(true);
  expect(() => readZip(zip, 100)).toThrow();
});

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a backup restores into a fresh workspace with the same data",
  async () => {
    const work = mkdtempSync(join(tmpdir(), "uc_data_backup_"));
    const previous = process.env.DATA_DIR;
    try {
      process.env.DATA_DIR = join(work, "first");
      await withDatabase(
        staffSession +
          `
      import { mkdirSync, writeFileSync } from "node:fs";
      import { join } from "node:path";
      const q = (text, ...args) => db.query(text).get(...args);
      await q("UPDATE workspace SET accent = 'teal', site_name = 'Acme feedback', vote_limit = 5, maintenance_mode = 1, maintenance_reason = 'Moving' WHERE id = 1");
      await q("INSERT INTO workflow_statuses (id, name, icon, color, category, position) VALUES ('shipping', 'Shipping', 'default', '#123456', 'in_progress', 9)");
      const role = await q("INSERT INTO roles (name, key, permissions, position) VALUES ('Support', NULL, '[\\"dashboard\\"]', 7) RETURNING id");
      const member = await q("INSERT INTO users (email, name, password_hash, co_owner) VALUES ('member@example.test', 'Member', 'secret-hash-value', 1) RETURNING id");
      await q("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)", member.id, role.id);
      const board = await q("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id");
      const tag = await q("INSERT INTO tags (name, color) VALUES ('UI', 'blue') RETURNING id");
      const post = await q("INSERT INTO posts (board_id, title, body, status, author_name, author_id, vote_count, comment_count) VALUES (?, 'Dark mode', '<p>Please</p>', 'shipping', 'Member', ?, 1, 2) RETURNING id", board.id, member.id);
      await q("INSERT INTO post_tags (post_id, tag_id) VALUES (?, ?)", post.id, tag.id);
      await q("INSERT INTO votes (post_id, voter_id, user_id) VALUES (?, 'visitor-1', ?)", post.id, member.id);
      const parent = await q("INSERT INTO comments (post_id, author_name, author_id, body) VALUES (?, 'Member', ?, 'First') RETURNING id", post.id, member.id);
      await q("INSERT INTO comments (post_id, parent_id, author_name, body, is_team) VALUES (?, ?, 'Staff', 'Reply', 1)", post.id, parent.id);
      await q("INSERT INTO post_notes (post_id, author_name, body) VALUES (?, 'Staff', 'Internal')", post.id);
      const entry = await q("INSERT INTO changelog_entries (title, body, author_name) VALUES ('v2', 'Body', 'Staff') RETURNING id");
      await q("INSERT INTO changelog_sections (entry_id, label, body) VALUES (?, 'Added', 'Dark mode')", entry.id);
      await q("INSERT INTO changelog_posts (entry_id, post_id) VALUES (?, ?)", entry.id, post.id);
      const task = await q("INSERT INTO tasks (title, creator_name) VALUES ('Build it', 'Staff') RETURNING id");
      const sub = await q("INSERT INTO tasks (title, creator_name, parent_id) VALUES ('Sub', 'Staff', ?) RETURNING id", task.id);
      await q("INSERT INTO task_posts (task_id, post_id) VALUES (?, ?)", task.id, post.id);
      await q("INSERT INTO task_tags (task_id, tag_id) VALUES (?, ?)", task.id, tag.id);
      await q("INSERT INTO task_blockers (task_id, blocker_id) VALUES (?, ?)", task.id, sub.id);
      await q("INSERT INTO post_github_links (post_id, kind, owner, repo, ref, url, title, state) VALUES (?, 'pull', 'acme', 'app', '7', 'https://github.com/acme/app/pull/7', 'Add dark mode', 'merged')", post.id);
      await q("INSERT INTO post_validations (post_id, voter_key, user_id, author_name, answer, comment) VALUES (?, 'user:' || ?, ?, 'Member', 'partly', 'Needs a toggle')", post.id, member.id, member.id);
      await q("INSERT INTO warnings (user_id, author_name, reason, post_id, post_title, created_at) VALUES (?, 'Staff', 'Be kind', ?, 'Dark mode', 1700000000)", member.id, post.id);
      await q("INSERT INTO post_discord (post_id, message_id) VALUES (?, '1111')", post.id);
      await q("INSERT INTO post_notices (post_id, kind, created_at) VALUES (?, 'shipped', 1700000000)", post.id);
      await q("INSERT INTO changelog_discord (entry_id, message_id) VALUES (?, '2222')", entry.id);
      await q("DELETE FROM posts WHERE id = ?", (await q("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Gone', 'X') RETURNING id", board.id)).id);
      await app.request("/api/github/settings", { method: "PATCH", headers, body: JSON.stringify({ token: "ghp_supersecret" }) });
      await app.request("/api/settings/api-keys", { method: "POST", headers, body: JSON.stringify({ name: "CI" }) });
      mkdirSync(join(process.env.DATA_DIR, "uploads"), { recursive: true });
      writeFileSync(join(process.env.DATA_DIR, "uploads", "abcdefghijklmnop.png"), "png-bytes");

      const status = await (await app.request("/api/backup/status", { headers })).json();
      assert.equal(status.canManage, true);
      assert.equal(status.empty, false);
      const json = await app.request("/api/backup", { headers });
      assert.equal(json.status, 200);
      const text = await json.text();
      for (const secret of ["ghp_supersecret", "secret-hash-value", "password_hash", "key_hash", "github_token"]) {
        assert.ok(!text.includes(secret), secret);
      }
      const doc = JSON.parse(text);
      assert.equal(doc.format, "usercue-backup");
      assert.equal(doc.version, 1);
      assert.equal(doc.tables.sessions, undefined);
      assert.equal(doc.tables.api_keys, undefined);
      assert.equal(doc.tables.warnings.length, 1);
      assert.equal(doc.settings.accent, "teal");
      assert.equal(doc.settings.maintenance_mode, undefined);
      assert.equal(doc.settings.maintenance_reason, undefined);
      const zip = await app.request("/api/backup?uploads=true", { headers });
      assert.equal(zip.headers.get("content-type"), "application/zip");
      writeFileSync(join(${JSON.stringify(work)}, "backup.json"), text);
      writeFileSync(join(${JSON.stringify(work)}, "backup.zip"), new Uint8Array(await zip.arrayBuffer()));
    `,
      );

      process.env.DATA_DIR = join(work, "second");
      await withDatabase(
        staffSession +
          `
      import { existsSync, readFileSync } from "node:fs";
      import { join } from "node:path";
      const original = JSON.parse(readFileSync(join(${JSON.stringify(work)}, "backup.json"), "utf8"));
      const zip = readFileSync(join(${JSON.stringify(work)}, "backup.zip"));
      const board = await db.query("SELECT id FROM boards ORDER BY id LIMIT 1").get();
      await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Local', 'Staff')").run(board.id);

      const member = await db.query("INSERT INTO users (email, name) VALUES ('other@example.test', 'Other') RETURNING id").get();
      const { ownerRoleId, setUserRoles } = await import("./apps/server/src/roles");
      const { sessionKey } = await import("./apps/server/src/secret");
      await setUserRoles(member.id, [(await db.query("SELECT id FROM roles WHERE key = 'staff'").get()).id]);
      const token = crypto.randomUUID();
      await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), member.id, Math.floor(Date.now() / 1000) + 3600);
      const staffOnly = await app.request("/api/backup", { headers: { Cookie: "sid=" + token } });
      assert.equal(staffOnly.status, 403);

      const made = await (await app.request("/api/settings/api-keys", { method: "POST", headers, body: JSON.stringify({ name: "Mine" }) })).json();
      const restore = (body, query = "") => app.request("/api/backup/restore" + query, { method: "POST", headers: { Cookie: headers.Cookie }, body });
      const refused = await restore(zip);
      assert.equal(refused.status, 409, await refused.clone().text());
      assert.equal((await restore("not json", "?replace=true")).status, 400);
      const restored = await restore(zip, "?replace=true");
      assert.equal(restored.status, 200, await restored.clone().text());
      assert.equal((await restored.json()).uploads, 1);
      assert.ok(existsSync(join(process.env.DATA_DIR, "uploads", "abcdefghijklmnop.png")));

      const me = await (await app.request("/api/auth/me", { headers })).json();
      assert.equal(me.user.email, "staff@example.test");
      assert.equal(me.maintenance, null);
      const again = await (await app.request("/api/backup", { headers })).json();
      for (const [table, rows] of Object.entries(original.tables)) {
        if (table === "audit_log") continue;
        assert.deepEqual(again.tables[table], rows, table);
      }
      const originalAudit = original.tables.audit_log.map((row) => row.id);
      assert.deepEqual(again.tables.audit_log.slice(0, originalAudit.length).map((row) => row.id), originalAudit);
      assert.deepEqual(again.settings, original.settings);
      const restoredPost = original.tables.posts.find((row) => row.title === "Dark mode").id;
      const restoredEntry = original.tables.changelog_entries[0].id;
      assert.deepEqual(await db.query("SELECT post_id, message_id FROM post_discord").all(), [{ post_id: restoredPost, message_id: "1111" }]);
      assert.deepEqual(await db.query("SELECT post_id, kind, created_at FROM post_notices").all(), [{ post_id: restoredPost, kind: "shipped", created_at: 1700000000 }]);
      assert.deepEqual(await db.query("SELECT entry_id, message_id FROM changelog_discord").all(), [{ entry_id: restoredEntry, message_id: "2222" }]);
      assert.deepEqual(await db.query("SELECT u.email, w.reason, w.post_id FROM warnings w JOIN users u ON u.id = w.user_id").all(), [{ email: "member@example.test", reason: "Be kind", post_id: restoredPost }]);
      const memberRow = await db.query("SELECT password_hash, co_owner FROM users WHERE email = 'member@example.test'").get();
      assert.equal(memberRow.password_hash, "");
      assert.equal(memberRow.co_owner, 1);
      const ghost = await db.query("SELECT COUNT(*)::int AS n FROM users WHERE email = 'other@example.test'").get();
      assert.equal(ghost.n, 0);

      const created = await app.request("/api/posts", { method: "POST", headers, body: JSON.stringify({ board: "ideas", title: "After restore" }) });
      assert.equal(created.status, 201, await created.clone().text());
      const maxBefore = Math.max(...original.tables.posts.map((row) => row.id));
      assert.ok((await created.json()).id > maxBefore);

      const keys = await (await app.request("/api/settings/api-keys", { headers })).json();
      assert.deepEqual(keys.map((key) => key.name), ["Mine"]);
      assert.equal((await app.request("/api/v1/me", { headers: { Authorization: "Bearer " + made.key } })).status, 200);

      const stale = structuredClone(original);
      for (const row of stale.tables.posts) if (row.author_name === "Member") row.author_name = "Old name";
      assert.equal((await restore(JSON.stringify(stale), "?replace=true")).status, 200);
      const names = await db.query("SELECT author_name FROM posts WHERE title = 'Dark mode'").get();
      assert.equal(names.author_name, "Member");
    `,
      );
    } finally {
      if (previous === undefined) delete process.env.DATA_DIR;
      else process.env.DATA_DIR = previous;
      rmSync(work, { recursive: true, force: true });
    }
  },
  60_000,
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "only untouched setup skips the replacement warning",
  () =>
    withDatabase(
      staffSession +
        `
const status=async()=> (await app.request("/api/backup/status",{headers})).json();
assert.equal((await status()).empty,true);
const {exportBackup,restoreBackup}=await import("./apps/server/src/backup");
const {document}=await exportBackup(false);
const {id:userId}=await db.query("SELECT id FROM users").get();
await db.exec("INSERT INTO boards(slug,name) VALUES ('bugs','Bugs'); INSERT INTO tags(name,color) VALUES ('Urgent','blue')");
const changed=await status();
assert.equal(changed.empty,false);
assert.equal(changed.counts.boards,1);
assert.equal(changed.counts.tags,1);
await assert.rejects(restoreBackup(document,{userId,replace:false}),{status:409});
assert.equal((await status()).counts.tags,1);
assert.equal((await status()).counts.boards,1);
await db.exec("DELETE FROM boards WHERE slug='bugs'; DELETE FROM tags; UPDATE workspace SET site_name='Sample'");
assert.equal((await status()).empty,false);
await db.exec("UPDATE workspace SET site_name=DEFAULT;UPDATE boards SET form_title='Details'");
assert.equal((await status()).empty,false);
`,
    ),
);
