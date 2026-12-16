import { test } from "bun:test";
import { withDatabase } from "../test/database";

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "weekly batches resume after interruption and retry uncertain deliveries",
  () =>
    withDatabase(`
import {mock} from 'bun:test'
import {initRoles,staffRoleId} from './apps/server/src/roles'
await initRoles()
const q=(sql,...args)=>db.query(sql).get(...args)
await q("INSERT INTO users(name,email) SELECT 'Sample '||i,'u'||i||'@example.test' FROM generate_series(1,502) i")
await q('INSERT INTO user_roles(user_id,role_id) SELECT id,? FROM users',await staffRoleId())
const {id}=await q("INSERT INTO boards(slug,name) VALUES ('ideas','Ideas') RETURNING id")
await q("UPDATE users SET email_digest=0 WHERE id=502");
let sent=[],uncertain=true,enabled=true;
const {id:old}=await q("INSERT INTO posts(board_id,title,author_name,created_at,vote_count) VALUES (?,'Old','Guest',1609459200,101) RETURNING id",id);
await q("INSERT INTO votes(post_id,voter_id,created_at) SELECT ?, 'import:1:'||i,1796637599 FROM generate_series(1,100) i",old);
await q("INSERT INTO votes(post_id,voter_id,created_at) VALUES (?,'fresh',1796637599)",old);
let weekly;

mock.module('./apps/server/src/mail',()=>({emailEnabled:async()=>true,sendDigestEmail:async({to,sections})=>{
 if(uncertain&&to==='u2@example.test'){uncertain=false;throw Error("delivery interrupted")}
 if(!weekly)weekly=sections;
 sent.push(to);
 if(sent.length===100)enabled=false;
 return {sent:true}
}}))
mock.module('./apps/server/src/mailpolicy',()=>({emailKindEnabled:async()=>enabled,noteEmailSent:async()=>{}}))
mock.module('./apps/server/src/origin',()=>({jobOrigin:()=> 'https://example.test'}))
mock.module('./apps/server/src/unsubscribe',()=>({unsubscribeLinks:()=>({})}))
const {runDigest}=await import('./apps/server/src/digest')
await q('UPDATE workspace SET digest_enabled=1,digest_day=1,digest_hour=9')
for (const date of ['2026-12-07T10:00:00Z','2026-12-14T10:00:00Z']) {
 const day=new Date(date)
 await q("INSERT INTO posts(board_id,title,author_name,created_at) VALUES (?,'Example','Sample',?)",id,day.getTime()/1000-20)
 sent=[];
 await runDigest(day);
 assert.equal(sent.length,100);
 enabled=true;
 await runDigest(new Date(day.getTime()+86400000));
 assert.equal(sent.length,501);
 assert.equal(new Set(sent).size,501);
 assert.ok(!sent.includes('u502@example.test'));
 await runDigest(new Date(day.getTime()+86400000));
 assert.equal(sent.length,501);
}
assert.equal(weekly.find(s=>s.heading==="Gaining votes").items[0].note,"1 new vote this week");
`),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a staff member who opts out during a batch is skipped",
  () =>
    withDatabase(`
import {mock} from 'bun:test'
import {initRoles,staffRoleId} from './apps/server/src/roles'
await initRoles()
const q=(sql,...args)=>db.query(sql).get(...args)
await q("INSERT INTO users(name,email) VALUES ('First','first@example.test'),('Second','second@example.test')")
await q('INSERT INTO user_roles(user_id,role_id) SELECT id,? FROM users',await staffRoleId())
await q("INSERT INTO boards(slug,name) VALUES ('ideas','Ideas')")
await q("INSERT INTO posts(board_id,title,author_name,created_at) VALUES (1,'Example','Guest',1796637599)")
let sent=[];
mock.module('./apps/server/src/mail',()=>({emailEnabled:async()=>true,sendDigestEmail:async({to})=>{
 sent.push(to);
 await q('UPDATE users SET email_digest=0 WHERE id=2');
 return {sent:true}
}}))
mock.module('./apps/server/src/mailpolicy',()=>({emailKindEnabled:async()=>true,noteEmailSent:async()=>{}}))
mock.module('./apps/server/src/origin',()=>({jobOrigin:()=> 'https://example.test'}))
mock.module('./apps/server/src/unsubscribe',()=>({unsubscribeLinks:()=>({})}))
const {runDigest}=await import('./apps/server/src/digest')
await q('UPDATE workspace SET digest_enabled=1,digest_day=1,digest_hour=9')
await runDigest(new Date('2026-12-07T10:00:00Z'));
assert.deepEqual(sent,['first@example.test']);
`),
);
