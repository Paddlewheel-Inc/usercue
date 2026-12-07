import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "staff-only answers stay with staff and the author",
  () =>
    withDatabase(
      staffSession +
        `
      const { sessionKey } = await import("./apps/server/src/secret");
      await db.query("INSERT INTO boards (slug, name) VALUES ('bugs', 'Bugs') ON CONFLICT DO NOTHING").run();
      const saved = await (await app.request("/api/boards/bugs/form", {
        method: "PUT", headers,
        body: JSON.stringify({
          template: "Version {Version}\\n\\nAccount {Account}", form: true, titlePattern: "Bug in {Version}",
          requirements: { titleMin: 0, titleMax: 0, bodyMin: 0, bodyMax: 0 },
          fields: [
            { kind: "short_text", label: "Version" },
            { kind: "short_text", label: "Account", staffOnly: true },
            { kind: "short_text", label: "Browser" },
          ],
        }),
      })).json();
      const ids = Object.fromEntries(saved.fields.map((f) => [f.label, String(f.id)]));
      assert.deepEqual(saved.fields.map((f) => f.staffOnly), [false, true, false]);

      const member = await db.query("INSERT INTO users (email, name) VALUES ('m@example.test', 'Member') RETURNING id").get();
      const other = await db.query("INSERT INTO users (email, name) VALUES ('o@example.test', 'Other') RETURNING id").get();
      const login = async (id) => {
        const token = crypto.randomUUID();
        await db.query("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(sessionKey(token), id, Math.floor(Date.now() / 1000) + 3600);
        return { Cookie: "sid=" + token, "Content-Type": "application/json" };
      };
      const memberHeaders = await login(member.id);
      const otherHeaders = await login(other.id);
      const created = await app.request("/api/posts", {
        method: "POST", headers: memberHeaders,
        body: JSON.stringify({ board: "bugs", fields: { [ids.Version]: "2.4", [ids.Account]: "acct-991", [ids.Browser]: "Firefox" } }),
      });
      assert.equal(created.status, 201, await created.clone().text());
      const post = await created.json();
      assert.ok(!post.body.includes("acct-991"));
      assert.equal(post.title, "Bug in 2.4");
      const labels = (fields) => fields.map((f) => f.label);
      assert.deepEqual(labels(post.fields), ["Version", "Account", "Browser"]);

      const view = async (h) => (await (await app.request("/api/posts/" + post.id, { headers: h })).json()).fields;
      assert.deepEqual(labels(await view({})), ["Version", "Browser"]);
      assert.deepEqual(labels(await view(otherHeaders)), ["Version", "Browser"]);
      assert.deepEqual(labels(await view(memberHeaders)), ["Version", "Account", "Browser"]);
      const staffView = await view(headers);
      assert.deepEqual(labels(staffView), ["Version", "Account", "Browser"]);
      assert.equal(staffView.find((f) => f.label === "Account").staffOnly, true);
      const list = await (await app.request("/api/posts?board=bugs")).json();
      assert.deepEqual(labels(list[0].fields), ["Version", "Browser"]);
      const search = await (await app.request("/api/posts?board=bugs&q=acct")).json();
      assert.equal(search.length, 0);

      const shown = Object.fromEntries(staffView.map((f) => [f.label, Boolean(f.shownInPost)]));
      assert.deepEqual(shown, { Version: true, Account: false, Browser: false });

      await db.query("INSERT INTO posts (board_id, title, body, author_name) SELECT id, 'Imported', '<p>Old text</p>', 'X' FROM boards WHERE slug = 'bugs'").run();
      const imported = await db.query("SELECT id FROM posts WHERE title = 'Imported'").get();
      await db.query("INSERT INTO post_field_values (post_id, field_id, value) VALUES (?, ?, '9.9')").run(imported.id, Number(ids.Version));
      const importedView = await (await app.request("/api/posts/" + imported.id)).json();
      assert.equal(importedView.fields[0].shownInPost, undefined);
    `,
    ),
);
