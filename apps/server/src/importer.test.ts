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
    assert.deepEqual(await importPosts([row, row], "file", 0), { created: 1, skipped: 1 });
    assert.deepEqual(await importPosts([row], "file", 1), { created: 0, skipped: 1 });
    assert.equal((await db.query("SELECT count(*)::int AS n FROM votes").get()).n, 4);
  `),
);
