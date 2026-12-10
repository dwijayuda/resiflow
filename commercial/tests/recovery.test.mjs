// Local-only rehearsal. No real accounts, remote commands, or durable backup artifacts.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const cli=resolve('node_modules/.bin/wrangler'),entry=resolve('src/index.ts'),migrations=resolve('migrations');
const H=x=>createHash('sha256').update(x).digest('hex');
const tables=['accounts','memberships','admin_roles','membership_ops'];
const transient=['sessions','auth_challenges','browser_flows','membership_previews','membership_commands','login_commands'];
const admin='00000000-0000-4000-8000-000000000011',member='00000000-0000-4000-8000-000000000012';
const p1='00000000-0000-4000-8000-000000000013',op1='00000000-0000-4000-8000-000000000014',p2='00000000-0000-4000-8000-000000000015',op2='00000000-0000-4000-8000-000000000016';
const oldToken='a'.repeat(64),newToken='b'.repeat(64),oldHash=H(oldToken),newHash=H(newToken);
const oldGeneration='synthetic-before-restore',newGeneration='synthetic-after-restore';
const origin='http://127.0.0.1:8789';
const env={...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'};
for(const key of Object.keys(env))if(/^CLOUDFLARE_|^CF_API_/.test(key))delete env[key];
async function database(root,name,id,generation){
 const dir=join(root,name);await mkdir(dir,{mode:0o700});const config=join(dir,'wrangler.json');
 await writeFile(config,JSON.stringify({name:'rf-r7-'+name,main:entry,compatibility_date:'2026-12-07',workers_dev:false,preview_urls:false,observability:{enabled:false},
  vars:{APP_ORIGIN:origin,AUTH_GENERATION:generation,CSRF_KEY:'ab'.repeat(32)},
  ratelimits:[{name:'RATE_LIMIT',namespace_id:'7002',simple:{limit:120,period:60}}],
  d1_databases:[{binding:'DB',database_name:'rf-r7-'+name,database_id:id,migrations_dir:migrations,remote:false}]}));
 // export does not accept a custom --persist-to in the reviewed CLI. Use
 // the default persistence inside a unique disposable config directory.
 const run=args=>execFileSync(cli,[...args,'--local','--config',config],{cwd:dir,env,encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024});
 run(['d1','migrations','apply','DB']);
 const execute=sql=>run(['d1','execute','DB','--command',sql]);
 const query=sql=>JSON.parse(run(['d1','execute','DB','--json','--command',sql])).map(x=>x.results);
 return {dir,config,run,execute,query,snapshot:()=>{const queryRows=query('SELECT * FROM accounts ORDER BY id;SELECT * FROM memberships ORDER BY account_id;SELECT * FROM admin_roles ORDER BY account_id;SELECT * FROM membership_ops ORDER BY target,new_revision,operation_id;');return Object.fromEntries(tables.map((t,i)=>[t,queryRows[i]]));}};
}
function auditConsistent(s){
 assert.equal(s.accounts.length,s.memberships.length);
 for(const m of s.memberships){
  let state={revision:0,status:'inactive',paid_through:0};
  for(const r of s.membership_ops.filter(x=>x.target===m.account_id)){
   assert.equal(r.previous_revision,state.revision);assert.equal(r.previous_status,state.status);assert.equal(r.previous_expiry,state.paid_through);
   assert.equal(r.new_revision,state.revision+1);
   state={revision:r.new_revision,status:r.new_status,paid_through:r.new_expiry};
  }
  assert.deepEqual({revision:m.revision,status:m.status,paid_through:m.paid_through},state);
 }
 const ids=new Set(s.accounts.map(a=>a.id));assert.ok(s.memberships.every(x=>ids.has(x.account_id)));assert.ok(s.admin_roles.every(x=>ids.has(x.account_id)));assert.ok(s.membership_ops.every(x=>ids.has(x.actor)&&ids.has(x.target)));
}
test('R7 actual local D1 logical backup and isolated restore: durable receipts preserved, credentials excluded, stale restoration blocked', {timeout:240000},async()=>{
 const root=await mkdtemp(join(tmpdir(),'rf-r7-recovery-'));let child,output='';
 try{
  const src=await database(root,'source','00000000-0000-4000-8000-000000000006',oldGeneration);
  const dst=await database(root,'restored','00000000-0000-4000-8000-000000000007',newGeneration);
  const now=src.query('SELECT unixepoch() now')[0][0].now,expiry=now+2592000;
  src.execute(`INSERT INTO accounts(id,issuer,subject,created_at) VALUES('${admin}','https://accounts.google.com','synthetic-recovery-admin',${now}),('${member}','https://accounts.google.com','synthetic-recovery-member',${now});
INSERT INTO admin_roles VALUES('${admin}',1);
INSERT INTO sessions(token_hash,account_id,generation,issued_at,expires_at,last_seen,verified_auth_at) VALUES('${oldHash}','${admin}','${oldGeneration}',${now},${now+3600},${now},${now});
INSERT INTO auth_challenges(state_hash,browser_hash,nonce,verifier_ciphertext,generation,expires_at) VALUES('${'c'.repeat(64)}','${'d'.repeat(64)}','SYNTHETIC_NONCE_SECRET','SYNTHETIC_PKCE_SECRET','${oldGeneration}',${now+300});
INSERT INTO browser_flows VALUES('${'d'.repeat(64)}','${'c'.repeat(64)}','${oldGeneration}',${now+300},0);
INSERT INTO membership_previews VALUES('${p1}','${admin}','${member}','${oldHash}','${oldGeneration}','extend','30d','BANK:RECOVERY-001','verified-payment',0,'inactive',0,'active',${expiry},${now},${now+120});
INSERT INTO membership_commands VALUES('${op1}','${p1}','${oldHash}','${oldGeneration}');`);
  const captured=src.snapshot();auditConsistent(captured);assert.equal(captured.membership_ops.length,1);assert.equal(captured.membership_ops[0].operation_id,op1);
  const backupDir=join(root,'backup');await mkdir(backupDir,{mode:0o700});const manifest=[];
  for(const table of tables){
   const path=join(backupDir,table+'.sql');src.run(['d1','export','DB','--table',table,'--no-schema','--output',path,'--skip-confirmation']);
   const data=await readFile(path),text=data.toString('utf8');assert.ok(data.length>0);assert.match(text,/INSERT INTO/i);
   for(const secret of [oldHash,oldToken,oldGeneration,'SYNTHETIC_NONCE_SECRET','SYNTHETIC_PKCE_SECRET'])assert.ok(!text.includes(secret),'transient credential leaked');
   for(const t of transient)assert.ok(!new RegExp('INSERT\\s+INTO\\s+["`\\[]?'+t+'\\b','i').test(text),'unexpected transient table');
   manifest.push({table,bytes:data.length,sha256:H(data)});
  }
  const verify=(item,data)=>{assert.equal(data.length,item.bytes);assert.equal(H(data),item.sha256);};
  const original=await readFile(join(backupDir,'accounts.sql'));const tampered=Buffer.from(original);tampered[0]^=1;assert.throws(()=>verify(manifest[0],tampered));
  // The source is quiescent during capture; no per-table consistency claim
  // for concurrent writes. Restore only into an empty isolated migrated DB.
  for(const item of manifest){
   const path=join(backupDir,item.table+'.sql');verify(item,await readFile(path));
   dst.run(['d1','execute','DB','--file',path]);
   if(item.table==='accounts')dst.execute('DELETE FROM memberships'); // account insert trigger creates placeholders
  }
  const restored=dst.snapshot();assert.deepEqual(restored,captured);auditConsistent(restored);
  for(const [i,t] of transient.entries())assert.equal(dst.query('SELECT count(*) n FROM '+t)[0][0].n,0);
  // A new payment/role event after the snapshot cannot be silently undone.
  const later=src.query('SELECT unixepoch() now')[0][0].now;
  src.execute(`INSERT INTO membership_previews VALUES('${p2}','${admin}','${member}','${oldHash}','${oldGeneration}','suspend',NULL,NULL,'owner-suspension',1,'active',${expiry},'suspended',${expiry},${later},${later+120});
INSERT INTO membership_commands VALUES('${op2}','${p2}','${oldHash}','${oldGeneration}');
UPDATE admin_roles SET active=0 WHERE account_id='${admin}';`);
  const trustedLatest=src.snapshot();auditConsistent(trustedLatest);assert.equal(trustedLatest.membership_ops.length,2);
  assert.notEqual(H(JSON.stringify(restored)),H(JSON.stringify(trustedLatest)));assert.throws(()=>assert.deepEqual(restored,trustedLatest),'outdated restore must not be promoted');
  // A synthetic replay of an old-generation row still cannot authorize
  // against the restored runtime's external generation. Deliberately seed
  // current generation in disposable DB only to exercise receipt retry.
  const t=dst.query('SELECT unixepoch() now')[0][0].now;
  dst.execute(`INSERT INTO sessions(token_hash,account_id,generation,issued_at,expires_at,last_seen,verified_auth_at) VALUES('${oldHash}','${admin}','${oldGeneration}',${t},${t+3600},${t},${t}),('${newHash}','${admin}','${newGeneration}',${t},${t+3600},${t},${t});`);
  child=spawn(cli,['dev','--local','--ip','127.0.0.1','--port','8789','--config',dst.config],{cwd:dst.dir,env,stdio:['ignore','pipe','pipe']});
  for(const s of [child.stdout,child.stderr])s.on('data',v=>{output=(output+v.toString()).slice(-12000);});
  let ready=false;for(let i=0;i<100;i++){if(child.exitCode!==null)break;try{if((await fetch(origin+'/api/session',{signal:AbortSignal.timeout(1000)})).status===401){ready=true;break;}}catch{}await delay(200);}
  assert.ok(ready,'restored local runtime unavailable: '+output);
  const request=async(path,token,body,csrf)=>fetch(origin+path,{method:body?'POST':'GET',headers:{Cookie:'__Host-rf-session='+token,...(body?{Origin:origin,'Content-Type':'application/json','x-resiflow-csrf':csrf}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});
  assert.equal((await request('/api/session',oldToken)).status,401);
  const sr=await request('/api/session',newToken);assert.equal(sr.status,200);const s=await sr.json();assert.equal(s.admin,true);
  const retry=await request('/api/admin/commit',newToken,{previewId:p1,operationId:op1},s.csrf);assert.equal(retry.status,200);assert.deepEqual(await retry.json(),captured.membership_ops[0]);
  const duplicate=await request('/api/admin/preview',newToken,{target:member,revision:1,action:'extend',term:'30d',paymentReference:'BANK:RECOVERY-001'},s.csrf);assert.equal(duplicate.status,409);
  console.log('R7_RECOVERY four allowlisted logical D1 exports, SHA256 verified import, audit chain exact, stale restore reconciliation mismatch, old generation denied, immutable receipt retry and duplicate transfer rejected; no promotion');
 }finally{if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),delay(5000)]);if(child.exitCode===null)child.kill('SIGKILL');}await rm(root,{recursive:true,force:true});}
});
