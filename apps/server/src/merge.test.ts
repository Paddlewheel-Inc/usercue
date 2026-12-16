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

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "merging moves issue, GitHub, card and preview links to the target once",
  () =>
    withDatabase(`
    import { mergePosts } from "./apps/server/src/merge";
    const board = await db.query("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas') RETURNING id").get();
    const post = db.query("INSERT INTO posts (board_id,title,author_name) VALUES (?,?,'Guest') RETURNING id");
    const source = await post.get(board.id, "Source");
    const target = await post.get(board.id, "Target");
    const issue = db.query("INSERT INTO post_issue_links (post_id,provider,key,title,public) VALUES (?,'jira',?,?,?)");
    await issue.run(source.id, "ABC-1", "Only on source", 1);
    await issue.run(source.id, "ABC-2", "Source copy", 0);
    await issue.run(target.id, "ABC-2", "Target copy", 1);
    const github = db.query("INSERT INTO post_github_links (post_id,kind,owner,repo,ref,url) VALUES (?,'issue','acme','app',?,?)");
    await github.run(source.id, "5", "https://github.com/acme/app/issues/5");
    await github.run(source.id, "6", "https://github.com/acme/app/issues/6");
    await github.run(target.id, "6", "https://github.com/acme/app/issues/6");
    await db.query("INSERT INTO pm_links (post_id,provider,external_id,key) VALUES (?,'linear','card-1','ENG-1')").run(source.id);
    const preview = db.query("INSERT INTO post_previews (post_id,label,url) VALUES (?,?,?)");
    await preview.run(source.id, "Staging", "https://staging.example.test/a");
    await preview.run(source.id, "Same", "https://staging.example.test/b");
    await preview.run(target.id, "Same", "https://staging.example.test/b");

    assert.equal(await mergePosts(source.id, target.id), true);

    assert.deepEqual(
      await db.query("SELECT post_id, key, title, public FROM post_issue_links ORDER BY key").all(),
      [
        { post_id: target.id, key: "ABC-1", title: "Only on source", public: 1 },
        { post_id: target.id, key: "ABC-2", title: "Target copy", public: 1 },
      ],
    );
    assert.deepEqual(
      await db.query("SELECT post_id, ref FROM post_github_links ORDER BY ref").all(),
      [{ post_id: target.id, ref: "5" }, { post_id: target.id, ref: "6" }],
    );
    assert.deepEqual(
      await db.query("SELECT post_id, external_id, key FROM pm_links").all(),
      [{ post_id: target.id, external_id: "card-1", key: "ENG-1" }],
    );
    assert.deepEqual(
      await db.query("SELECT post_id, label, url FROM post_previews ORDER BY url").all(),
      [
        { post_id: target.id, label: "Staging", url: "https://staging.example.test/a" },
        { post_id: target.id, label: "Same", url: "https://staging.example.test/b" },
      ],
    );
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "merging keeps the target's own project card when both posts have one",
  () =>
    withDatabase(`
    import { mergePosts } from "./apps/server/src/merge";
    const board = await db.query("INSERT INTO boards (slug,name) VALUES ('ideas','Ideas') RETURNING id").get();
    const post = db.query("INSERT INTO posts (board_id,title,author_name) VALUES (?,?,'Guest') RETURNING id");
    const source = await post.get(board.id, "Source");
    const target = await post.get(board.id, "Target");
    const card = db.query("INSERT INTO pm_links (post_id,provider,external_id) VALUES (?,'linear',?)");
    await card.run(source.id, "source-card");
    await card.run(target.id, "target-card");
    const review=await mergePosts(source.id,target.id);
    assert.equal(review.length,1);
    assert.equal(await mergePosts(source.id,target.id,[review[0].id]),true);
    assert.deepEqual(
      await db.query("SELECT post_id, external_id FROM pm_links").all(),
      [{ post_id: target.id, external_id: "target-card" }],
    );
  `),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "merges carry compatible answers and require current consent for each conflict",
  () =>
    withDatabase(`
import {mergePosts} from "./apps/server/src/merge";
await db.exec(\`
 INSERT INTO boards(slug,name) VALUES ('ideas','Ideas');
 INSERT INTO posts(board_id,title,author_name) VALUES (1,'Source','Guest'),(1,'Target','Guest'),(1,'Third','Guest');
 INSERT INTO board_fields(board_id,kind,label) VALUES (1,'text','Platform'),(1,'text','Version');
 INSERT INTO post_field_values VALUES (1,1,'Mac'),(2,1,'Linux'),(1,2,'14');
 INSERT INTO post_validations(post_id,voter_key,answer) VALUES (1,'one','yes'),(2,'one','partly'),(1,'two','yes');
 INSERT INTO pm_links(post_id,provider,external_id,url) VALUES (1,'linear','A','https://example.test/a'),(2,'linear','B','https://example.test/b');
\`);
const conflicts=await mergePosts(1,2);
assert.equal(conflicts.length,3);
const keys=conflicts.map(c=>c.id);
assert.equal((await mergePosts(1,2,keys.slice(1))).length,3);
assert.equal((await db.query("SELECT id FROM posts").all()).length,3);
assert.equal((await db.query("SELECT * FROM pm_links").all()).length,2);
await db.exec("UPDATE post_field_values SET value='Windows' WHERE post_id=1 AND field_id=1");
const refreshed=await mergePosts(1,2,keys);
assert.equal(refreshed.length,3);
assert.equal(await mergePosts(1,2,refreshed.map(c=>c.id)),true);
assert.deepEqual((await db.query("SELECT value FROM post_field_values WHERE post_id=2 ORDER BY field_id").all()).map(r=>r.value),['Linux','14']);
assert.deepEqual((await db.query("SELECT answer FROM post_validations WHERE post_id=2 ORDER BY voter_key").all()).map(r=>r.answer),['partly','yes']);
assert.equal((await db.query("SELECT external_id FROM pm_links WHERE post_id=2").get()).external_id,'B');
assert.equal(await mergePosts(2,3),true);
const saved=await db.query("SELECT * FROM post_merge_history WHERE post_id=3").all();
assert.equal(saved.length,3);
assert.match(JSON.stringify(saved),/Windows/);
assert.match(JSON.stringify(saved),/example.test\\/a/);
assert.match(JSON.stringify(saved),/example.test\\/b/);
`),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "cross-board merges match equivalent fields and archive unmatched answers",
  () =>
    withDatabase(`
import {mergePosts} from "./apps/server/src/merge";
await db.exec(\`
INSERT INTO boards(slug,name) VALUES ('one','One'),('two','Two');
INSERT INTO posts(board_id,title,author_name) VALUES (1,'Source','Guest'),(2,'Target','Guest');
INSERT INTO board_fields(board_id,kind,label) VALUES (1,'text','Platform'),(2,'text','Platform'),(1,'text','Other');
INSERT INTO post_field_values VALUES(1,1,'Linux'),(1,3,'Extra');
\`);
const review=await mergePosts(1,2);
assert.equal(review.length,1);
assert.equal(review[0].label,'Other');
assert.equal(await mergePosts(1,2,[review[0].id]),true);
assert.deepEqual(await db.query("SELECT * FROM post_field_values").all(),[{post_id:2,field_id:2,value:'Linux'}]);
`),
);
