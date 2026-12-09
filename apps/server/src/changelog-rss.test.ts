import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "the changelog feed loads only the newest fifty entries and their sections",
  () =>
    withDatabase(`
    import { app } from "./apps/server/src/app";
    await db.exec("INSERT INTO workspace (id) VALUES (1) ON CONFLICT DO NOTHING; UPDATE workspace SET changelog_enabled = 1");
    const addEntry = db.query("INSERT INTO changelog_entries (title, body, author_name, published_at) VALUES (?, ?, 'Team', ?) RETURNING id");
    const addSection = db.query("INSERT INTO changelog_sections (entry_id, label, body, position) VALUES (?, 'Notes', ?, 0)");
    for (let i = 1; i <= 55; i++) {
      const entry = await addEntry.get("Entry " + i, "<p>Body " + i + "</p>", 1000 + i);
      await addSection.run(entry.id, "Section " + i);
    }
    const draft = await addEntry.get("Draft", "<p>Draft body</p>", null);
    await addSection.run(draft.id, "Draft section");

    const statement = Object.getPrototypeOf(db.query("SELECT 1"));
    const all = statement.all;
    let mostRows = 0;
    statement.all = async function (...args) {
      const rows = await all.apply(this, args);
      mostRows = Math.max(mostRows, rows.length);
      return rows;
    };
    const response = await app.request("http://localhost/api/changelog/rss");
    statement.all = all;
    assert.equal(response.status, 200);
    const xml = await response.text();

    const titles = [...xml.matchAll(/<item><title>([^<]*)<\\/title>/g)].map((match) => match[1]);
    assert.deepEqual(titles, Array.from({ length: 50 }, (_, i) => "Entry " + (55 - i)));
    assert.match(xml, /<p>Body 55<\\/p><p><strong>Notes<\\/strong> Section 55<\\/p>/);
    assert.match(xml, /Section 6</);
    assert.doesNotMatch(xml, /Section 5</);
    assert.doesNotMatch(xml, /Draft/);
    assert.ok(mostRows <= 50, "loaded " + mostRows + " rows for a fifty-item feed");
  `),
);
