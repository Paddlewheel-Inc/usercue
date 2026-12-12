import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { SQL } from "bun";
import { withDatabase } from "../test/database";

const databaseUrl = process.env.TEST_DATABASE_URL;

test.skipIf(!databaseUrl)(
  "nested writes follow the outer transaction and can roll back independently",
  () =>
    withDatabase(`
    await db.exec("CREATE TABLE marks (label TEXT)");
    const mark = db.query("INSERT INTO marks VALUES (?)");
    await db.transaction(async () => {
      await mark.run("outer");
      await assert.rejects(db.transaction(async () => {
        await mark.run("inner");
        throw new Error("discard inner");
      }));
      await db.transaction(() => mark.run("kept"));
    });
    await assert.rejects(db.transaction(async () => {
      await db.transaction(() => mark.run("discard with outer"));
      throw new Error("discard outer");
    }));
    assert.deepEqual(await db.query("SELECT label FROM marks ORDER BY label").all(),
      [{label: "kept"}, {label: "outer"}]);
  `),
);

test.skipIf(!databaseUrl)(
  "fresh database initializes twice without losing existing data",
  async () => {
    const admin = new SQL(databaseUrl!);
    const schema = `startup_${randomUUID().replaceAll("-", "")}`;
    await admin.unsafe(`CREATE SCHEMA ${schema}`);
    try {
      const url = new URL(databaseUrl!);
      url.searchParams.set("options", `-csearch_path=${schema}`);
      const start = async () => {
        const child = Bun.spawn(
          [
            process.execPath,
            "-e",
            'const {initDb}=await import("./apps/server/src/db.ts");await initDb();process.exit(0);',
          ],
          {
            cwd: fileURLToPath(new URL("../../..", import.meta.url)),
            env: { ...process.env, DATABASE_URL: url.toString() },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        const error = await new Response(child.stderr).text();
        const code = await child.exited;
        expect(error).not.toContain("role_id does not exist");
        if (code !== 0) throw new Error(`Database startup failed: ${error}`);
      };
      await start();
      await admin.unsafe(
        `INSERT INTO ${schema}.users (name,email) VALUES ('Preserved user','preserved@example.test')`,
      );
      await admin.unsafe(
        `INSERT INTO ${schema}.roles (name,permissions) VALUES ('Legacy role','["posts:read"]')`,
      );
      await admin.unsafe(
        `UPDATE ${schema}.users SET role_id=(SELECT id FROM ${schema}.roles WHERE name='Legacy role')`,
      );
      await admin.unsafe(
        `ALTER TABLE ${schema}.api_keys DROP COLUMN permissions, DROP COLUMN last_modified_at`,
      );
      await admin.unsafe(
        `INSERT INTO ${schema}.api_keys (user_id,name,key_hash,prefix) SELECT id,'Preserved key','test-hash','test-prefix' FROM ${schema}.users`,
      );
      await admin.unsafe(`
        WITH board AS (INSERT INTO ${schema}.boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id),
        post AS (INSERT INTO ${schema}.posts (board_id, title, author_name)
                 SELECT id, 'A guest suggestion', 'Preserved user' FROM board RETURNING id)
        INSERT INTO ${schema}.comments (post_id, body, author_name)
        SELECT id, 'A guest comment', 'Preserved user' FROM post`);
      await start();
      const [guest] =
        await admin.unsafe(`SELECT p.author_id AS post_author, c.author_id AS comment_author
        FROM ${schema}.posts p JOIN ${schema}.comments c ON c.post_id = p.id`);
      expect(guest.post_author).toBeNull();
      expect(guest.comment_author).toBeNull();
      const keys = await admin.unsafe(
        `SELECT permissions,last_modified_at,created_at FROM ${schema}.api_keys`,
      );
      expect(keys[0]?.permissions).toBe('["posts:read"]');
      expect(keys[0]?.last_modified_at).toBe(keys[0]?.created_at);
      const users = await admin.unsafe(`SELECT name FROM ${schema}.users`);
      expect(users[0]?.name).toBe("Preserved user");
      const columns =
        await admin`SELECT column_name FROM information_schema.columns WHERE table_schema=${schema} AND table_name='users' AND column_name='role_id'`;
      expect(columns.length).toBe(1);
    } finally {
      await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    }
  },
);

test.skipIf(!databaseUrl)("carries legacy email settings into Postbound columns", async () => {
  const admin = new SQL(databaseUrl!);
  const schema = `legacy_${randomUUID().replaceAll("-", "")}`;
  await admin.unsafe(`CREATE SCHEMA ${schema}`);
  try {
    const url = new URL(databaseUrl!);
    url.searchParams.set("options", `-csearch_path=${schema}`);
    const start = async () => {
      const child = Bun.spawn(
        [
          process.execPath,
          "-e",
          'const {initDb}=await import("./apps/server/src/db.ts");await initDb();process.exit(0);',
        ],
        {
          cwd: fileURLToPath(new URL("../../..", import.meta.url)),
          env: { ...process.env, DATABASE_URL: url.toString() },
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      const error = await new Response(child.stderr).text();
      const code = await child.exited;
      if (code !== 0) throw new Error(`Database startup failed: ${error}`);
    };
    await start();
    for (const column of ["enabled", "from", "key_cipher", "key_hash"]) {
      await admin.unsafe(
        `ALTER TABLE ${schema}.workspace RENAME COLUMN postbound_${column} TO resend_${column}`,
      );
    }
    await admin.unsafe(
      `UPDATE ${schema}.workspace SET resend_enabled = 1, resend_from = 'UserCue <hello@example.com>', resend_key_cipher = 'cipher', resend_key_hash = 'hash'`,
    );
    await start();
    const rows = await admin.unsafe(
      `SELECT postbound_enabled, postbound_from, postbound_key_cipher, postbound_key_hash FROM ${schema}.workspace`,
    );
    expect(rows[0]?.postbound_enabled).toBe(1);
    expect(rows[0]?.postbound_from).toBe("UserCue <hello@example.com>");
    expect(rows[0]?.postbound_key_cipher).toBe("cipher");
    expect(rows[0]?.postbound_key_hash).toBe("hash");
    const legacy =
      await admin`SELECT column_name FROM information_schema.columns WHERE table_schema=${schema} AND table_name='workspace' AND column_name LIKE 'resend_%'`;
    expect(legacy.length).toBe(0);
  } finally {
    await admin.unsafe(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});

test.skipIf(!databaseUrl)(
  "starts after the built-in roles are renamed and their old names reused",
  () =>
    withDatabase(`
    const { initRoles } = await import("./apps/server/src/roles");
    await initRoles();
    await db.exec("UPDATE roles SET name = 'Team' WHERE key = 'staff'");
    await db.exec("UPDATE roles SET name = 'Everyone' WHERE key = 'member'");
    await db.exec("INSERT INTO roles (name, permissions) VALUES ('Staff', '[]'), ('Member', '[]')");
    await initDb();
    const keys = await db.query("SELECT name, key FROM roles WHERE name IN ('Staff', 'Member', 'Team', 'Everyone') ORDER BY name").all();
    assert.deepEqual(keys, [
      { name: "Everyone", key: "member" },
      { name: "Member", key: null },
      { name: "Staff", key: null },
      { name: "Team", key: "staff" },
    ]);
  `),
);

test.skipIf(!databaseUrl)("recent votes per post are indexed for the trending sort", () =>
  withDatabase(`
    const index = await db
      .query("SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'votes_post_created'")
      .get();
    assert.match(index?.indexdef ?? "", /ON \\S*votes USING btree \\(post_id, created_at\\)/);
  `),
);
