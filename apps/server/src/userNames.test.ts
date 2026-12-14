import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

const database = !process.env.TEST_DATABASE_URL;

const provider = `
  ${staffSession}
  const { env } = await import("./apps/server/src/env");
  env.production = true;
  env.publicUrl = "";
  env.publicDomain = "feedback.example.test";
  const configured = await app.request("/api/auth/providers/github", {
    method: "PUT",
    headers,
    body: JSON.stringify({ clientId: "fixture", secret: crypto.randomUUID(), enabled: true }),
  });
  assert.equal(configured.status, 200);
  const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
  const person = async (subject, name, suspended = 0) => {
    const user = await db.query("INSERT INTO users (email, name, suspended) VALUES (?, ?, ?) RETURNING id").get(subject + "@example.test", name, suspended);
    await db.query("INSERT INTO oauth_accounts (provider, subject, user_id) VALUES ('github', ?, ?)").run(subject, user.id);
    await db.query("INSERT INTO posts (board_id, title, author_id, author_name) VALUES (?, 'Post', ?, ?)").run(board.id, user.id, name);
    return user.id;
  };
  const signIn = async (subject, name = "Provider name") => {
    globalThis.fetch = async (url) => Response.json(
      String(url).includes("token") ? { access_token: "x" }
        : String(url).endsWith("/emails") ? []
        : { id: Number(subject), name, login: "someone" });
    const start = await app.request("/api/auth/oauth/github");
    const cookie = start.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    const state = new URL(start.headers.get("Location")).searchParams.get("state");
    return app.request("/api/auth/oauth/github/callback?code=abc&state=" + state, { headers: { Cookie: cookie } });
  };
  const cookiesOf = (response) => response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const names = async (id) => {
    const user = await db.query("SELECT name FROM users WHERE id = ?").get(id);
    const post = await db.query("SELECT author_name FROM posts WHERE author_id = ?").get(id);
    return [user.name, post.author_name];
  };
`;

test.skipIf(database)("every copied person's name in the schema is kept in step", () =>
  withDatabase(`
    import { USER_NAME_COPIES } from "./apps/server/src/db";
    const rows = await db.query(
      "SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND column_name ~ '^(author|actor|creator|sender|reporter|requested_by|edited_by)_name$'"
    ).all();
    const kept = new Set(["audit_log.actor_name"]);
    assert.deepEqual(
      rows.map((row) => row.t + "." + row.c).filter((column) => !kept.has(column)).sort(),
      USER_NAME_COPIES.map((copy) => copy.table + "." + copy.name).sort(),
    );
    for (const copy of USER_NAME_COPIES) {
      const id = await db.query(
        "SELECT 1 AS found FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?"
      ).get(copy.table, copy.id);
      assert.ok(id, copy.table + "." + copy.id + " is missing");
      const index = await db.query(
        "SELECT 1 AS found FROM pg_index ix JOIN pg_class t ON t.oid = ix.indrelid JOIN pg_namespace n ON n.oid = t.relnamespace JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ix.indkey[0] WHERE n.nspname = current_schema() AND t.relname = ? AND a.attname = ?"
      ).get(copy.table, copy.id);
      assert.ok(index, copy.table + "." + copy.id + " has no index");
    }
  `),
);

test.skipIf(database)("a new display name replaces the old one on everything already written", () =>
  withDatabase(`
    ${staffSession}
    const staff = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    const other = await db.query("INSERT INTO users (email, name) VALUES ('robin@example.test', 'Robin') RETURNING id").get();
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const created = await app.request("/api/posts", {
      method: "POST", headers,
      body: JSON.stringify({ board: "ideas", title: "Dark mode", body: "<p>Please</p>" }),
    });
    assert.equal(created.status, 201);
    const post = await created.json();
    const commented = await app.request("/api/posts/" + post.id + "/comments", {
      method: "POST", headers, body: JSON.stringify({ body: "<p>On it</p>" }),
    });
    assert.equal(commented.status, 201);
    const edited = await app.request("/api/posts/" + post.id, {
      method: "PATCH", headers, body: JSON.stringify({ title: "Dark mode please" }),
    });
    assert.equal(edited.status, 200);
    const guest = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Guest idea', 'Staff') RETURNING id").get(board.id);
    await db.query("INSERT INTO changelog_entries (title, author_id, author_name) VALUES ('December', ?, 'Staff')").run(staff.id);
    await db.query("INSERT INTO team_board (author_id, author_name, body) VALUES (?, 'Staff', 'Hello'), (?, 'Robin', 'Hi')").run(staff.id, other.id);
    await db.query("INSERT INTO messages (user_id, sender_id, sender_name, body) VALUES (?, ?, 'Staff', 'Hello')").run(other.id, staff.id);
    await db.query("INSERT INTO notifications (user_id, kind, actor_id, actor_name, title, path) VALUES (?, 'mention', ?, 'Staff', 'Dark mode', '/')").run(other.id, staff.id);
    await db.query("INSERT INTO audit_log (actor_id, actor_name, action, summary) VALUES (?, 'Staff', 'test', 'Did something')").run(staff.id);

    const renamed = await app.request("/api/auth/me", {
      method: "PATCH", headers, body: JSON.stringify({ name: "Sam Rivers" }),
    });
    assert.equal(renamed.status, 200);

    const detail = await (await app.request("/api/posts/" + post.id, { headers })).json();
    assert.equal(detail.authorName, "Sam Rivers");
    assert.equal(detail.comments[0].authorName, "Sam Rivers");
    const authors = await (await app.request("/api/posts/authors?board=ideas")).json();
    assert.deepEqual(authors.filter((author) => author.id === staff.id).map((author) => author.name), ["Sam Rivers"]);

    const one = (sql, ...args) => db.query(sql).get(...args);
    assert.equal((await one("SELECT edited_by_name AS n FROM posts WHERE id = ?", post.id)).n, "Sam Rivers");
    assert.equal((await one("SELECT author_name AS n FROM post_revisions WHERE post_id = ?", post.id)).n, "Sam Rivers");
    assert.equal((await one("SELECT actor_name AS n FROM status_changes WHERE post_id = ?", post.id)).n, "Sam Rivers");
    assert.equal((await one("SELECT author_name AS n FROM changelog_entries")).n, "Sam Rivers");
    assert.equal((await one("SELECT sender_name AS n FROM messages")).n, "Sam Rivers");
    assert.equal((await one("SELECT actor_name AS n FROM notifications")).n, "Sam Rivers");
    assert.equal((await one("SELECT author_name AS n FROM team_board WHERE author_id = ?", other.id)).n, "Robin");
    assert.equal((await one("SELECT author_name AS n FROM posts WHERE id = ?", guest.id)).n, "Staff");
    assert.equal((await one("SELECT actor_name AS n FROM audit_log WHERE action = 'test'")).n, "Staff");

    const { USER_NAME_COPIES } = await import("./apps/server/src/db");
    for (const copy of USER_NAME_COPIES) {
      const stale = await one(
        "SELECT COUNT(*)::int AS n FROM " + copy.table + " WHERE " + copy.id + " = ? AND " + copy.name + " <> 'Sam Rivers'",
        staff.id,
      );
      assert.equal(stale.n, 0, copy.table + "." + copy.name + " still has the old name");
    }
  `),
);

test.skipIf(database)("names copied before an upgrade are brought up to date once", () =>
  withDatabase(`
    const user = await db.query("INSERT INTO users (email, name) VALUES ('sam@example.test', 'Sam Rivers') RETURNING id").get();
    const board = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas') RETURNING id").get();
    const post = await db.query("INSERT INTO posts (board_id, title, author_id, author_name) VALUES (?, 'Dark mode', ?, 'Sam') RETURNING id").get(board.id, user.id);
    const guest = await db.query("INSERT INTO posts (board_id, title, author_name) VALUES (?, 'Guest idea', 'Sam') RETURNING id").get(board.id);
    await db.query("INSERT INTO comments (post_id, author_id, author_name, body) VALUES (?, ?, 'Sam', 'Hi')").run(post.id, user.id);
    const name = async (table, id) => (await db.query("SELECT author_name AS n FROM " + table + " WHERE id = ?").get(id)).n;

    await initDb();
    assert.equal(await name("posts", post.id), "Sam");

    await db.query("DELETE FROM schema_marks WHERE key = 'user_name_copies'").run();
    await initDb();
    assert.equal(await name("posts", post.id), "Sam Rivers");
    assert.equal(await name("posts", guest.id), "Sam");
    assert.equal((await db.query("SELECT author_name AS n FROM comments").get()).n, "Sam Rivers");
  `),
);

test.skipIf(database)("a provider sign-in renames active accounts but not suspended ones", () =>
  withDatabase(`
    ${provider}
    const active = await person("701", "Active");
    const suspended = await person("702", "Suspended", 1);

    assert.equal((await signIn("701")).headers.get("Location"), "/");
    assert.deepEqual(await names(active), ["Provider name", "Provider name"]);

    const refused = await signIn("702");
    assert.equal(refused.headers.get("Location"), "/?error=Sign-in%20unavailable.");
    assert.deepEqual(await names(suspended), ["Suspended", "Suspended"]);
  `),
);

test.skipIf(database)("a name chosen on the account page outlasts provider sign-ins", () =>
  withDatabase(`
    ${provider}
    const id = await person("801", "First");
    const first = await signIn("801");
    assert.deepEqual(await names(id), ["Provider name", "Provider name"]);

    const saved = await app.request("/api/auth/me", {
      method: "PATCH",
      headers: { Cookie: cookiesOf(first), "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Chosen name" }),
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(await names(id), ["Chosen name", "Chosen name"]);

    assert.equal((await signIn("801", "Another provider name")).headers.get("Location"), "/");
    assert.deepEqual(await names(id), ["Chosen name", "Chosen name"]);
  `),
);

test.skipIf(database)("a provider name waits until the two-factor code is accepted", () =>
  withDatabase(`
    ${provider}
    const { encryptSecret } = await import("./apps/server/src/secret");
    const { generateTotpSecret, totpCode } = await import("./apps/server/src/totp");
    const id = await person("901", "Before");
    const secret = generateTotpSecret();
    await db.query("UPDATE users SET totp_enabled = 1, totp_secret_cipher = ? WHERE id = ?").run(encryptSecret(secret), id);

    const challenged = await signIn("901");
    assert.equal(challenged.headers.get("Location"), "/login?twoFactor=1");
    assert.deepEqual(await names(id), ["Before", "Before"]);

    const finish = (code) => app.request("/api/auth/login/two-factor", {
      method: "POST",
      headers: { Cookie: cookiesOf(challenged), "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    assert.equal((await finish("000000")).status, 401);
    assert.deepEqual(await names(id), ["Before", "Before"]);

    assert.equal((await finish(await totpCode(secret))).status, 200);
    assert.deepEqual(await names(id), ["Provider name", "Provider name"]);
  `),
);

test.skipIf(database)("a chosen name is still marked as chosen after a backup is restored", () =>
  withDatabase(`
    ${provider}
    import { exportBackup, restoreBackup } from "./apps/server/src/backup";
    const id = await person("811", "Picked");
    await db.query("UPDATE users SET name_chosen = 1 WHERE id = ?").run(id);
    const { document } = await exportBackup(false);
    assert.equal(document.tables.users.find((u) => u.id === id).name_chosen, 1);

    const staff = await db.query("SELECT id FROM users WHERE email = 'staff@example.test'").get();
    await restoreBackup(JSON.parse(JSON.stringify(document)), { userId: staff.id, replace: true });
    const restored = await db.query("SELECT id, name_chosen FROM users WHERE name = 'Picked'").get();
    assert.equal(restored.name_chosen, 1);

    assert.equal((await signIn("811")).headers.get("Location"), "/");
    assert.equal((await db.query("SELECT name FROM users WHERE id = ?").get(restored.id)).name, "Picked");
    assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM users WHERE name = 'Provider name'").get()).n, 0);
  `),
);
