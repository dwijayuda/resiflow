import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,copyFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const cli=resolve('node_modules/.bin/wrangler');
test('R7 actual D1 additive OIDC migration preserves preexisting account, membership, admin and session rows', {timeout:120000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rf-r7-migration-')),m=join(dir,'migrations'),config=join(dir,'wrangler.json'),state=join(dir,'state'),env={...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'};
 for(const key of Object.keys(env))if(/^CLOUDFLARE_|^CF_API_/.test(key))delete env[key];
 try{
  await mkdir(m);await copyFile('migrations/0001_commercial.sql',join(m,'0001_commercial.sql'));
  await writeFile(config,JSON.stringify({name:'rf-r7-migration-test',compatibility_date:'2026-12-07',workers_dev:false,preview_urls:false,d1_databases:[{binding:'DB',database_name:'rf-r7-migration-test',database_id:'00000000-0000-4000-8000-000000000005',migrations_dir:m,remote:false}]}));
  const run=(args)=>execFileSync(cli,[...args,'--local','--persist-to',state,'--config',config],{env,encoding:'utf8',timeout:30000});
  run(['d1','migrations','apply','DB']);
  const id='00000000-0000-4000-8000-000000000001',hash='a'.repeat(64),now=Math.floor(Date.now()/1000),generation='synthetic-local-generation';
  const seed=join(dir,'seed.sql');await writeFile(seed,`INSERT INTO accounts(id,issuer,subject,email,created_at) VALUES('${id}','https://accounts.google.com','synthetic-migration',NULL,${now});
UPDATE memberships SET status='active',paid_through=${now+3600},revision=1 WHERE account_id='${id}';
INSERT INTO admin_roles VALUES('${id}',1);
INSERT INTO sessions(token_hash,account_id,generation,issued_at,expires_at,last_seen,verified_auth_at) VALUES('${hash}','${id}','${generation}',${now},${now+7200},${now},${now});`);
  run(['d1','execute','DB','--file',seed]);
  const query=sql=>JSON.parse(run(['d1','execute','DB','--json','--command',sql]))[0].results;
  const sql='SELECT a.id,a.subject,m.status,m.paid_through,m.revision,r.active,s.token_hash,s.expires_at FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN admin_roles r ON r.account_id=a.id JOIN sessions s ON s.account_id=a.id';
  const before=query(sql);assert.equal(before.length,1);assert.equal(before[0].revision,1);await copyFile('migrations/0002_oidc.sql',join(m,'0002_oidc.sql'));
  run(['d1','migrations','apply','DB']);assert.deepEqual(query(sql),before);assert.deepEqual(query('SELECT browser_hash,login_flow FROM sessions'),[{browser_hash:null,login_flow:null}]);assert.deepEqual(query('SELECT count(*) n FROM login_commands'),[{n:0}]);
  run(['d1','migrations','apply','DB']);assert.deepEqual(query(sql),before);
  console.log('R7_MIGRATION actual local D1 upgrade from 0001 to 0002 and idempotent migration replay');
 }finally{await rm(dir,{recursive:true,force:true});}
});
