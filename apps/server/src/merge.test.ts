import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "merging suggestions preserves each task link once",
  () =>
    withDatabase(`
    import { mergePosts } from "./apps/server/src/merge";
    const board = await db.query("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas') RETURNING id").get();
    const post = db.query("INSERT INTO posts (board_id,title,author_name) VALUES (?,?,'Guest') RETURNING id");
    const source = await post.get(board.id, 'Source');
    const target = await post.get(board.id, 'Target');
    const tasks = await db.query("INSERT INTO tasks (title,creator_name) VALUES ('Shared','Staff'),('Source only','Staff') RETURNING id").all();
    const link = db.query("INSERT INTO task_posts (task_id,post_id,created_at) VALUES (?,?,1)");
    for (const task of tasks) await link.run(task.id, source.id);
    await link.run(tasks[0].id, target.id);
    assert.equal(await mergePosts(source.id, target.id), true);
    const links = await db.query("SELECT task_id, post_id, created_at FROM task_posts ORDER BY task_id").all();
    assert.deepEqual(links, tasks.map(task => ({ task_id: task.id, post_id: target.id, created_at: 1 })));
    assert.equal(await mergePosts(source.id, target.id), false);
  `),
);
