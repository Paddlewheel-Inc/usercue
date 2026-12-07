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

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "merging keeps one copy of an auto-reply both posts received",
  () =>
    withDatabase(`
    import { mergePosts } from "./apps/server/src/merge";
    const board = await db.query("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas') RETURNING id").get();
    const staff = await db.query("INSERT INTO users (name,email) VALUES ('Staff','s@example.test') RETURNING id").get();
    const tag = await db.query("INSERT INTO tags (name,color) VALUES ('Bug','red') RETURNING id").get();
    const reply = db.query("INSERT INTO auto_replies (tag_id,author_id,body) VALUES (?,?,?) RETURNING id");
    const shared = await reply.get(tag.id, staff.id, "<p>Thanks</p>");
    const orphan = await reply.get(tag.id, staff.id, "<p>Second</p>");
    const post = db.query("INSERT INTO posts (board_id,title,author_name) VALUES (?,?,'Guest') RETURNING id");
    const source = await post.get(board.id, "Source");
    const target = await post.get(board.id, "Target");
    const comment = db.query("INSERT INTO comments (post_id,parent_id,author_name,body,is_team) VALUES (?,?,?,?,?) RETURNING id");
    const link = db.query("INSERT INTO auto_reply_posts (reply_id,post_id,comment_id) VALUES (?,?,?)");
    const targetReply = await comment.get(target.id, null, "Staff", "<p>Thanks</p>", 1);
    const sourceReply = await comment.get(source.id, null, "Staff", "<p>Thanks</p>", 1);
    const answer = await comment.get(source.id, sourceReply.id, "Guest", "Cheers", 0);
    await link.run(shared.id, target.id, targetReply.id);
    await link.run(shared.id, source.id, sourceReply.id);
    const sourceSecond = await comment.get(source.id, null, "Staff", "<p>Second</p>", 1);
    await link.run(orphan.id, source.id, sourceSecond.id);
    await link.run(orphan.id, target.id, null);
    assert.equal(await mergePosts(source.id, target.id), true);
    const comments = await db.query("SELECT id, parent_id FROM comments WHERE post_id = ? ORDER BY id").all(target.id);
    assert.deepEqual(comments.map((c) => c.id), [targetReply.id, answer.id, sourceSecond.id]);
    assert.equal(comments[1].parent_id, targetReply.id);
    const records = await db.query("SELECT reply_id, post_id, comment_id FROM auto_reply_posts ORDER BY reply_id").all();
    assert.deepEqual(records, [
      { reply_id: shared.id, post_id: target.id, comment_id: targetReply.id },
      { reply_id: orphan.id, post_id: target.id, comment_id: sourceSecond.id },
    ]);
    assert.equal((await db.query("SELECT comment_count FROM posts WHERE id = ?").get(target.id)).comment_count, 3);
  `),
);
