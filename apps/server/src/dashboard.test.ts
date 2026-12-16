import { test } from "bun:test";
import { staffSession, withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "overview filters by stage before limiting assigned and popular requests",
  () =>
    withDatabase(
      staffSession +
        `
await db.exec("INSERT INTO workflow_statuses(id,name,icon,color,category,position) VALUES('queued','Queued','default','#fff','planned',6)");
await db.exec(\`INSERT INTO posts(board_id,title,status,author_name,assignee_id,created_at,vote_count)
 SELECT b.id,'Post '||i,CASE WHEN i=0 THEN 'open' WHEN i=1 THEN 'queued' ELSE 'complete' END,'Staff',u.id,1750000000+i,1
 FROM users u,boards b,generate_series(0,51) i\`);
for(const query of ["overview=wanted&sort=top","overview=assigned&sort=new&assignee=1"]){
 const r=await app.request("/api/posts?limit=5&"+query,{headers});
 assert.equal(r.status,200);
 assert.deepEqual((await r.json()).map(p=>p.status),["queued","open"]);
}
`,
    ),
);
