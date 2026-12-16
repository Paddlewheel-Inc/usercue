import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "imported totals stay out of recent votes and the yearly recap",
  () =>
    withDatabase(`
import {importPosts} from "./apps/server/src/importer";
import {buildRecap} from "./apps/server/src/recap";
import {app} from "./apps/server/src/app";
const q=(sql,...args)=>db.query(sql).get(...args);
const {id}=await q("INSERT INTO users(name,email) VALUES ('Example','u@example.test') RETURNING id");
const row={title:"Old",board:"Ideas",authorName:"Example",authorEmail:"u@example.test",status:"open",body:"",votes:100,createdAt:1609459200,tags:[]};
await importPosts([row,{...row,title:"New",votes:0,authorEmail:""}]);
await db.exec("INSERT INTO votes(post_id,voter_id) VALUES(1,'one'),(2,'a'),(2,'b');UPDATE posts SET vote_count=(SELECT count(*) FROM votes WHERE post_id=posts.id)");
const posts=await (await app.request("/api/posts?sort=trending")).json();
assert.deepEqual(posts.map(p=>p.title),["New","Old"]);
assert.equal((await q("SELECT vote_count FROM posts WHERE id=1")).vote_count,101);
assert.equal((await buildRecap({id,staff:true},new Date().getUTCFullYear())).votesReceived,1);
`),
);
