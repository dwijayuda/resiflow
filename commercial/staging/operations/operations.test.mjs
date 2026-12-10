import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdtemp,rm,cp,symlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {execFileSync} from 'node:child_process';
import {validatePlan,validateActiveConfig,assessUsage} from './config.mjs';
import {hash} from './core.mjs';
import {captureLocalRoutes,captureHostedRoutes} from './smoke.mjs';
import {prepareDisposableRestore,verifyRestoredState} from './recovery.mjs';
import {makeLocalManifest,verifyLocalManifest,inventoryCommercial} from './provenance.mjs';
import {inert,plan,active,recoveryFixture} from './fixtures.mjs';
import {routeCases} from '../contract.mjs';
import {startLocal} from '../../tests/local-runtime.mjs';
const root=resolve('..'),change=(v,fn)=>{const c=structuredClone(v);fn(c);return c;};
test('exact active configuration for synthetic reviewed Free and Paid plans',()=>{
 const p=plan();assert.equal(validateActiveConfig(active(p),p,inert).mode,'offline-consistency-only');
 const paid=change(p,x=>Object.assign(x.budget,{plan:'paid',cpuMs:50,maxExtraSpendCents:500,workerSpendLimitCents:300,workerSpendLimitConfirmed:true}));assert.ok(validateActiveConfig(active(paid),paid,inert).configSha256);
});
for(const [label,mutate] of [
 ['wrong account',c=>c.account_id='2'.repeat(32)],['alternate URL',c=>c.workers_dev=true],['version URL',c=>c.preview_urls=true],['wildcard',c=>c.routes[0].pattern='*.example.invalid/*'],['wrong origin',c=>c.vars.APP_ORIGIN='https://production.example.invalid'],['inline secret',c=>c.vars.GOOGLE_CLIENT_SECRET='synthetic-only'],['runtime fixture',c=>c.main='staging/security-harness.ts'],['legacy assets',c=>c.assets.directory='../dist'],['SPA fallback',c=>c.assets.not_found_handling='single-page-application'],['auto-provision',c=>delete c.d1_databases[0].database_id],['restore DB',c=>c.d1_databases[0].database_id=plan().restoreDatabaseId],['remote dev',c=>c.d1_databases[0].remote=true],['extra binding',c=>c.kv_namespaces=[]],['preview env',c=>c.env={preview:{}}],['logging',c=>c.observability.enabled=true],['custom build',c=>c.build={command:'echo fixture'}],['Free CPU config',c=>c.limits={cpu_ms:10}]
])test('configuration rejects '+label,()=>{const p=plan();assert.throws(()=>validateActiveConfig(change(active(p),mutate),p,inert),/active_config_mismatch/);});
for(const [label,mutate] of [
 ['same source/restore',p=>p.restoreDatabaseId=p.databaseId],['DB collision',p=>p.inventory.databaseIds.push(p.databaseId)],['origin collision',p=>p.inventory.origins.push(p.origin)],['workers.dev',p=>p.origin='https://test.workers.dev'],['IP',p=>p.origin='https://127.0.0.1'],['URL credentials',p=>p.origin='https://test:pass@example.invalid'],['unreviewed inventory',p=>p.inventory.reviewed=false],['shell unapproved',p=>p.perimeter.shellApproved=false],['unsupported Access',p=>p.perimeter.policy='full-origin-access'],['shutdown missing',p=>p.budget.stopOperatorReady=false],['quota exceeded',p=>p.budget.maxWorkerRequests=100001],['paid limit missing',p=>Object.assign(p.budget,{plan:'paid',maxExtraSpendCents:300,workerSpendLimitCents:200})],['wrong parent',p=>p.parent='0'.repeat(40)]
])test('plan rejects '+label,()=>assert.throws(()=>validatePlan(change(plan(),mutate))));
test('usage guard stops at 80 percent, CPU, spend, failures or stale observations',()=>{
 const p=plan(),now=1800000000000,o={observedAt:now,requests:10,rowsRead:10,rowsWritten:10,storageBytes:100,cpuMaxMs:4,extraSpendCents:0,providerBlocked:false,authOrPrivacyFailure:false};
 assert.equal(assessUsage(p,o,now).decision,'within-reviewed-observation');
 for(const [key,value] of [['requests',800],['rowsRead',8000],['rowsWritten',800],['storageBytes',8000000],['cpuMaxMs',11],['extraSpendCents',1],['providerBlocked',true],['authOrPrivacyFailure',true]])assert.equal(assessUsage(p,{...o,[key]:value},now).decision,'STOP');
 assert.throws(()=>assessUsage(p,{...o,observedAt:now-900001},now),/usage_stale/);assert.throws(()=>assessUsage(p,{...o,requests:-1},now));
 const paid=change(p,x=>Object.assign(x.budget,{plan:'paid',cpuMs:50,maxExtraSpendCents:500,workerSpendLimitCents:300,workerSpendLimitConfirmed:true}));assert.equal(assessUsage(paid,{...o,extraSpendCents:240},now).decision,'STOP');
});
const protectedHeaders={'cache-control':'no-store','content-type':'application/json','x-content-type-options':'nosniff','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"};
test('redacted smoke actual loopback HTTP, no redirect or credentials',async()=>{
 const body='<html>synthetic root</html>',seen=[];let mode='normal';
 const server=createServer((req,res)=>{
  seen.push({method:req.method,path:req.url,cookie:req.headers.cookie,authorization:req.headers.authorization});
  const row=Object.entries(routeCases).find(([,r])=>r.method===req.method&&r.path===req.url);
  if(!row){res.writeHead(418);res.end();return;}const [name,route]=row;
  if(mode==='redirect'&&name==='root'){res.writeHead(302,{Location:'/must-not-follow'});res.end();return;}
  if(mode==='oversize'&&name==='root'){res.writeHead(200,{'content-type':'text/html'});res.end(Buffer.alloc(1048577));return;}
  res.writeHead(route.status,name==='root'?{'content-type':'text/html'}:name==='missingAsset'?{'content-type':'text/plain'}:protectedHeaders);res.end(name==='root'?body:'synthetic response not logged');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://localhost:'+server.address().port;
 try{
  const r=await captureLocalRoutes(origin,hash(body));assert.equal(Object.keys(r.observations).length,8);assert.equal(seen.length,8);assert.ok(seen.every(x=>!x.cookie&&!x.authorization));assert.ok(!JSON.stringify(r).includes('synthetic response'));
  mode='redirect';await assert.rejects(captureLocalRoutes(origin,hash(body)));assert.ok(!seen.some(x=>x.path==='/must-not-follow'));
  mode='oversize';await assert.rejects(captureLocalRoutes(origin,hash(body)),/probe_failed:root/);
  await assert.rejects(captureLocalRoutes('https://example.invalid',hash(body)),/local_probe_only/);
  await assert.rejects(captureHostedRoutes(plan(),{approvedOrigin:'https://wrong.invalid',approvalRef:plan().approvalRef,approvedVersion:plan().databaseId,anonymousProbesApproved:false},hash(body)),/probe_not_approved/);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('actual local workerd/D1 stage anonymous route capture', {timeout:120000},async()=>{
 const origin='http://localhost:8787',sql="INSERT INTO staging_policy VALUES(1,'http://localhost:8787','localhost'); INSERT INTO staging_audience VALUES('synthetic-admin',1),('synthetic-admin2',1),('synthetic-member',1),('synthetic-disabled',1);";
 const runtime=await startLocal('wrangler.security-test.jsonc',sql,origin,'wrangler.security-provider-test.jsonc');
 try{const e=await captureLocalRoutes(origin,hash(await readFile(join(root,'dist-commercial/index.html'))));assert.equal(Object.keys(e.observations).length,8);console.log('R7C_OPS_SMOKE actual local workerd/D1, eight anonymous route observations');}finally{await runtime.close();}
});
for(const [name,mutate] of [
 ['tamper snapshot',f=>f.snapshot.accounts[0].email='changed@example.invalid'],['receipt revision',f=>f.snapshot.membership_ops[0].new_revision=2],['receipt policy',f=>f.snapshot.membership_ops[0].new_expiry+=1000],['missing history',f=>f.snapshot.membership_ops=[]],['transient backup',f=>f.snapshot.sessions=[]],['unexpected column',f=>f.snapshot.accounts[0].token_hash='a'.repeat(64)],['stale authority',f=>f.authority.audience[1].enabled=1],['incomplete ledger',f=>f.authority.credentialInventoryComplete=false],['same target',f=>f.approval.targetDatabaseId=f.p.databaseId],['attached target',f=>f.approval.targetDetached=false],['nonempty target',f=>f.approval.targetEmpty=false],['unquiesced',f=>f.approval.sourceQuiesced=false],['same generation',f=>f.approval.newGenerationSha256=f.approval.oldGenerationSha256]
])test('restore rejects '+name,()=>{const f=recoveryFixture();mutate(f);assert.throws(()=>prepareDisposableRestore(f.p,f.snapshot,f.authority,f.approval));});
const selects={snapshot:['SELECT * FROM accounts ORDER BY id','SELECT * FROM memberships ORDER BY account_id','SELECT * FROM membership_ops ORDER BY target,new_revision,operation_id'],audience:'SELECT * FROM staging_audience ORDER BY subject',roles:'SELECT * FROM admin_roles ORDER BY account_id',policy:'SELECT * FROM staging_policy'};
function state(query,counts){return {snapshot:Object.fromEntries(['accounts','memberships','membership_ops'].map((t,i)=>[t,query(selects.snapshot[i])])),audience:query(selects.audience),roles:query(selects.roles),policy:query(selects.policy),counts:Object.fromEntries(Object.keys(counts).map(t=>[t,query('SELECT count(*) n FROM '+t)[0].n]))};}
test('parameterized disposable recovery on actual SQLite schema, exact authority and receipt',async()=>{
 const f=recoveryFixture(),p=prepareDisposableRestore(f.p,f.snapshot,f.authority,f.approval),db=new DatabaseSync(':memory:');
 try{
  for(const n of ['0001_commercial.sql','0002_oidc.sql','0003_staging_security.sql'])db.exec(await readFile('migrations/'+n,'utf8'));
  db.exec('BEGIN');for(const s of p.statements)assert.equal(db.prepare(s.sql).run(...s.params).changes,1);db.exec('COMMIT');
  const actual=state(sql=>db.prepare(sql).all().map(r=>({...r})),p.expectedCounts);
  assert.equal(verifyRestoredState(f.p,p,f.snapshot,f.authority,actual).eligibleForPromotion,false);
  assert.equal(p.retiredCredentialIds.length,2);assert.equal(actual.audience.find(a=>a.subject==='synthetic-member').enabled,0);
  assert.throws(()=>db.exec('DELETE FROM staging_policy'));assert.throws(()=>db.exec('UPDATE membership_ops SET new_expiry=0'));
  assert.throws(()=>verifyRestoredState(f.p,p,f.snapshot,f.authority,change(actual,a=>a.counts.sessions=1)),/restore_count_mismatch/);
  assert.throws(()=>verifyRestoredState(f.p,change(p,x=>x.expectedCounts.sessions=1),f.snapshot,f.authority,change(actual,a=>a.counts.sessions=1)),/restore_count_mismatch/);
  assert.throws(()=>verifyRestoredState(f.p,change(p,x=>x.expectedCounts.staging_credentials=1),f.snapshot,f.authority,change(actual,a=>a.counts.staging_credentials=1)),/restore_count_mismatch/);
  assert.throws(()=>verifyRestoredState(f.p,p,f.snapshot,f.authority,change(actual,a=>a.audience[0].enabled=1-a.audience[0].enabled)),/restore_state_mismatch/);
 }finally{db.close();}
});
test('disposable logical recovery actual pinned local D1', {timeout:120000},async()=>{
 const f=recoveryFixture(),p=prepareDisposableRestore(f.p,f.snapshot,f.authority,f.approval),dir=await mkdtemp(join(tmpdir(),'r7c-ops-d1-'));
 // Fixture-only interpolation of fixed synthetic values, never actual data.
 const literal=v=>v===null?'NULL':typeof v==='number'?String(v):"'"+v.replaceAll("'","''")+"'";
 const config=join(dir,'wrangler.json');await writeFile(config,JSON.stringify({name:'resiflow-r7c-local-recovery',main:resolve('src/index.ts'),compatibility_date:'2026-12-07',workers_dev:false,preview_urls:false,observability:{enabled:false},d1_databases:[{binding:'DB',database_name:'resiflow-r7c-local-recovery',database_id:f.p.restoreDatabaseId,migrations_dir:resolve('migrations'),remote:false}]}));
 const env={...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'};for(const k of Object.keys(env))if(/^(CLOUDFLARE_|CF_API_)/.test(k))delete env[k];
 const cli=resolve('node_modules/.bin/wrangler'),run=args=>execFileSync(cli,[...args,'--local','--config',config],{cwd:dir,env,encoding:'utf8',timeout:45000,maxBuffer:4*1024*1024});
 try{
  run(['d1','migrations','apply','DB']);const sql=join(dir,'synthetic.sql');
  await writeFile(sql,p.statements.map(s=>{let i=0;const line=s.sql.replaceAll('?',()=>literal(s.params[i++]));assert.equal(i,s.params.length);return line+';';}).join('\n'));
  run(['d1','execute','DB','--file',sql]);
  const statements=[...selects.snapshot,selects.audience,selects.roles,selects.policy,...Object.keys(p.expectedCounts).map(t=>'SELECT count(*) n FROM '+t)];
  const result=JSON.parse(run(['d1','execute','DB','--json','--command',statements.join(';')+';'])).map(x=>x.results);const map=new Map(statements.map((s,i)=>[s,result[i]]));
  assert.equal(verifyRestoredState(f.p,p,f.snapshot,f.authority,state(s=>map.get(s),p.expectedCounts)).verifiedLogicalState,true);
  console.log('R7C_OPS_D1 disposable local D1 exact receipt and current authority, ten transient/credential tables empty, no promotion');
 }finally{await rm(dir,{recursive:true,force:true});}
});
test('actual byte manifest, commercial offline inventory, Worker graph, locks and migrations', {timeout:120000},async()=>{
 const p=plan(),{configSha256}=validateActiveConfig(active(p),p,inert),head=process.env.EXPECTED_HEAD;assert.match(head??'',/^[a-f0-9]{40}$/);
 const record=await makeLocalManifest(root,head,configSha256);
 assert.equal(record.manifest.commercial.precacheCount,194);assert.equal(record.manifest.commercial.offlineVersion,'82b1d63a804aee39100f7847f90365ed67afc79398df388b1c24da027626230a');
 assert.equal(record.manifest.hostedVersion,null);assert.ok(record.manifest.worker.inputs.length>100);assert.equal(await verifyLocalManifest(root,record,head,configSha256),true);
 await assert.rejects(verifyLocalManifest(root,change(record,r=>r.manifest.worker.sha256='0'.repeat(64)),head,configSha256),/manifest_mismatch/);
 const dir=await mkdtemp(join(tmpdir(),'r7c-ops-manifest-'));try{
  await cp(join(root,'dist-commercial'),join(dir,'dist-commercial'),{recursive:true});await cp(join(root,'scripts'),join(dir,'scripts'),{recursive:true});
  const index=join(dir,'dist-commercial/index.html');await writeFile(index,Buffer.concat([await readFile(index),Buffer.from('tamper')]));await assert.rejects(inventoryCommercial(dir),/offline_asset_digest_mismatch/);
  await cp(join(root,'dist-commercial/index.html'),index);await symlink(index,join(dir,'dist-commercial/assets/symlink.js'));await assert.rejects(inventoryCommercial(dir),/nonregular_asset/);
 }finally{await rm(dir,{recursive:true,force:true});}
 if(process.env.R7C_OPS_MANIFEST)await writeFile(process.env.R7C_OPS_MANIFEST,JSON.stringify(record,null,2)+'\n',{mode:0o600});
 console.log('R7C_OPS_MANIFEST '+record.manifestSha256+' '+record.manifest.commercial.files.length+' static files; '+record.manifest.worker.inputs.length+' bundle inputs; local only');
});
