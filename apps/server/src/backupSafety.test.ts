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
