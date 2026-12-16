import { test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withDatabase } from "../test/database";

const setup = `
import {initRoles} from "./apps/server/src/roles";
import {mkdirSync, writeFileSync, readFileSync, existsSync} from "node:fs";
import {join} from "node:path";
import {exportBackup,restoreBackup} from "./apps/server/src/backup";
await initRoles();
const q=(sql,...args)=>db.query(sql).get(...args);
const {id:userId}=await q("INSERT INTO users(name,email) VALUES ('Sample','example@example.test') RETURNING id");
const {id:board}=await q("INSERT INTO boards(slug,name) VALUES ('ideas','Ideas') RETURNING id");
const dir=join(process.env.DATA_DIR,"uploads");
mkdirSync(dir,{recursive:true});
const path=join(dir,"first.png");
writeFileSync(path,"original");
const file={name:"uploads/first.png",read:()=>Buffer.from("updated")};
const options={userId,replace:true};
`;

async function workspace(script: string) {
  const previous = process.env.DATA_DIR;
  const work = mkdtempSync(join(tmpdir(), "restore-test-"));
  process.env.DATA_DIR = work;
  try {
    await withDatabase(setup + script);
  } finally {
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    rmSync(work, { recursive: true, force: true });
  }
}

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a failed last upload preserves the entire workspace and a retry installs both files",
  () =>
    workspace(`
const {document}=await exportBackup(false);
await q("INSERT INTO posts(board_id,title,author_name) VALUES (?,'Local','Staff')",board);
const second={name:"uploads/second.png",read:()=>Buffer.from("second")};
await assert.rejects(restoreBackup(document,{...options,files:[file,{...second,saveTo:()=>{throw Error('disk full')}}]}),/disk full/);
assert.equal((await q("SELECT COUNT(*)::int AS n FROM posts")).n,1);
assert.equal(readFileSync(path,"utf8"),"original");
assert.equal(await q("SELECT id FROM audit_log WHERE action='backup.restored'"),undefined);
await restoreBackup(document,{...options,files:[file,second]});
assert.equal((await q("SELECT COUNT(*)::int AS n FROM posts")).n,0);
assert.equal(readFileSync(path,"utf8"),"updated");
assert.equal(readFileSync(join(dir,"second.png"),"utf8"),"second");
assert.equal((await q("SELECT COUNT(*)::int AS n FROM audit_log WHERE action='backup.restored'")).n,1);
`),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "startup rolls back uncommitted files and keeps committed files",
  () =>
    workspace(`
const {recoverRestore,stageUploads}=await import("./apps/server/src/restoreFiles");
const prepare=()=>stageUploads([file,{name:"uploads/new.png",read:()=>Buffer.from("new")}]);
const install=await prepare();
await assert.rejects(db.transaction(async()=>{await install();throw Error("crash")}),/crash/);
await recoverRestore();
await recoverRestore();
assert.equal(readFileSync(path,"utf8"),"original");
assert.equal(existsSync(join(dir,"new.png")),false);
await db.transaction(await prepare());
await recoverRestore();
assert.equal(readFileSync(path,"utf8"),"updated");
assert.equal(readFileSync(join(dir,"new.png"),"utf8"),"new");
`),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "one database snapshot and stable upload copies survive concurrent changes",
  () =>
    workspace(`
const proto=Object.getPrototypeOf(db.query("SELECT 1"));
const all=proto.all;
let inserted=false;
proto.all=async function(...args){
 const result=await all.apply(this,args);
 if(!inserted && this.text.includes('FROM "posts" ORDER BY')){
  inserted=true;
  await db.detached(()=>db.transaction(async()=>{
   const post=await q("INSERT INTO posts(board_id,title,author_name) VALUES (?,'Concurrent','Sample') RETURNING id",board);
   await q("INSERT INTO votes(post_id,voter_id) VALUES (?,'one')",post.id);
   await q("UPDATE workspace SET site_name='Changed'");
  }));
 }
 return result;
};
const snapshot=await exportBackup(true);
proto.all=all;
assert.ok(inserted);
assert.equal(snapshot.document.tables.posts.length,0);
assert.equal(snapshot.document.tables.votes.length,0);
assert.notEqual(snapshot.document.settings.site_name,"Changed");
await restoreBackup(snapshot.document,{...options,files:[file]});
assert.equal(Buffer.from(await snapshot.files[0].read()).toString(),"original");
snapshot.release();
assert.equal(existsSync(snapshot.files[0].path),false);
`),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "backups replace the record of imported rows with the matching history",
  () =>
    workspace(`
const {importPosts}=await import("./apps/server/src/importer");
const retry=()=>importPosts([{title:"Dateless",body:"",board:"ideas",authorName:"Sample",authorEmail:"",createdAt:null,status:"open",tags:[],votes:0}],"file");
const before=(await exportBackup(false)).document;
await retry();
const after=(await exportBackup(false)).document;
for(const clean of [false,true]){
 if(clean)await db.exec("DELETE FROM feedback_import_rows");
 await restoreBackup(before,options);
 assert.equal((await retry()).created,1);
 if(clean)await db.exec("DELETE FROM feedback_import_rows");
 await restoreBackup(after,options);
 assert.equal((await retry()).created,0);
 assert.equal((await q("SELECT count(*)::int AS n FROM posts")).n,1);
}
`),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "only the backup format controls version refusal, older backups can omit delivery records",
  () =>
    workspace(`
const {parseBackup,BACKUP_VERSION}=await import("./apps/server/src/backup");
const {document}=await exportBackup(false);
assert.equal(parseBackup({...document,appVersion:"9.0.0"}).appVersion,"9.0.0");
assert.throws(()=>parseBackup({...document,version:BACKUP_VERSION+1}),/backup format/i);
for(const k of ["post_discord","post_notices","changelog_discord","feedback_import_rows"])delete document.tables[k];
const result=await restoreBackup(document,options);
assert.equal(typeof result.rows.roles,"number");
for(const k of ["post_discord","post_notices","changelog_discord","feedback_import_rows"])assert.deepEqual(await db.query("SELECT * FROM "+k).all(),[]);
`),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a missing upload in the archive prevents replacement",
  () =>
    workspace(`
const {document}=await exportBackup(false);
document.uploads=["first.png","missing.png"];
await q("INSERT INTO posts(board_id,title,author_name) VALUES (?,'Keep me','Staff')",board);
await assert.rejects(restoreBackup(document,{...options,files:[file]}),/missing an upload/i);
assert.equal((await q("SELECT title FROM posts")).title,"Keep me");
assert.equal(readFileSync(path,"utf8"),"original");
`),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "a broken upload directory cannot silently produce an empty export",
  () =>
    workspace(`
const {renameSync}=await import("node:fs");
renameSync(dir,dir+"-saved");
writeFileSync(dir,"not a directory");
await assert.rejects(exportBackup(true),/ENOTDIR/);
`),
);

test.skipIf(!process.env.TEST_DATABASE_URL)(
  "startup leaves unrelated files alone when there is no restore to recover",
  () =>
    workspace(`
const {recoverRestore}=await import("./apps/server/src/restoreFiles");
const other=join(process.env.DATA_DIR,"restore-pending");
mkdirSync(other);
writeFileSync(join(other,"notes.txt"),"keep");
await recoverRestore();
assert.equal(readFileSync(join(other,"notes.txt"),"utf8"),"keep");
`),
);
