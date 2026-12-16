import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "retrying an import preserves distinct undated rows",
  () =>
    withDatabase(`
    import { importPosts } from "./apps/server/src/importer";
    const row = { title: "Same title", body: "", status: "open", board: "Ideas", authorName: "",
      authorEmail: "", votes: 2, createdAt: null, tags: [] };
    const counts = await Promise.all([importPosts([row], "file", 0), importPosts([row], "file", 0)]);
    assert.equal(counts.reduce((sum, batch) => sum + batch.created, 0), 1);
    assert.deepEqual(await importPosts([row, row], "file", 0), { created: 1, skipped: 1, invalidAnswers: 0 });
    assert.deepEqual(await importPosts([row], "file", 1), { created: 0, skipped: 1, invalidAnswers: 0 });
    assert.equal((await db.query("SELECT count(*)::int AS n FROM votes").get()).n, 4);
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "imports fill in board fields and check their types",
  () =>
    withDatabase(`
    import { importPosts } from "./apps/server/src/importer";
    const bugs = await db.query("INSERT INTO boards (slug, name) VALUES ('ideas', 'Ideas'), ('bugs', 'Bugs') RETURNING id, slug").all();
    const bugId = bugs.find((b) => b.slug === "bugs").id;
    const add = db.query("INSERT INTO board_fields (board_id, kind, label, options, required, position) VALUES (?, ?, ?, ?, ?, ?) RETURNING id");
    const version = (await add.get(bugId, "number", "Version", "[]", 1, 0)).id;
    const area = (await add.get(bugId, "select", "Area", '["Web","Mobile"]', 0, 1)).id;
    const blocking = (await add.get(bugId, "checkbox", "Blocking", "[]", 0, 2)).id;
    const base = { body: "", status: "open", board: "", authorName: "", authorEmail: "", votes: 0, createdAt: null, tags: [] };
    const result = await importPosts([
      { ...base, title: "One", fields: { [version]: "2", [area]: "web", [blocking]: "Yes" } },
      { ...base, title: "Two", fields: { [version]: "two", [area]: "Desktop", [blocking]: "no" } },
      { ...base, title: "Three", fields: {} },
      { ...base, title: "Elsewhere", board: "Ideas", fields: { [version]: "5" } },
    ], "fields", 0, { board: "bugs" });
    assert.deepEqual(result, { created: 4, skipped: 0, invalidAnswers: 2 });
    const values = await db.query(
      "SELECT p.title, f.label, v.value, b.slug FROM post_field_values v JOIN posts p ON p.id = v.post_id JOIN board_fields f ON f.id = v.field_id JOIN boards b ON b.id = p.board_id ORDER BY p.id, f.position",
    ).all();
    assert.deepEqual(values.map((r) => [r.title, r.label, r.value, r.slug]), [
      ["One", "Version", "2", "bugs"],
      ["One", "Area", "Web", "bugs"],
      ["One", "Blocking", "yes", "bugs"],
    ]);
    const boards = await db.query("SELECT p.title, b.slug FROM posts p JOIN boards b ON b.id = p.board_id ORDER BY p.id").all();
    assert.deepEqual(boards.map((r) => r.slug), ["bugs", "bugs", "bugs", "ideas"]);
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "undated rows follow the chosen board and old imports need confirmation",
  () =>
    withDatabase(`
import {importPosts} from "./apps/server/src/importer";
await db.exec("INSERT INTO boards(slug,name) VALUES ('ideas','Ideas'),('bugs','Bugs')");
const row={title:'Print',body:'',board:'',authorEmail:'',authorName:'',votes:0,status:'open',tags:[],createdAt:null};
const run=(board)=>importPosts([row,{...row,board:'Ideas',title:'Fixed'}],'mixed',0,{board});
assert.equal((await run('ideas')).created,2);
assert.equal((await run('ideas')).created,0);
assert.equal((await run('bugs')).created,1);
assert.equal((await run('bugs')).created,0);
await db.exec("INSERT INTO feedback_import_rows VALUES ('legacy',0)");
await assert.rejects(importPosts([row],'legacy',0,{board:'bugs'}),/earlier import/);
const retry=()=>importPosts([row],'legacy',0,{board:'bugs',confirmLegacy:true});
assert.equal((await retry()).created,1);
assert.equal((await importPosts([row],'legacy',0,{board:'bugs'})).created,0);
`),
);
