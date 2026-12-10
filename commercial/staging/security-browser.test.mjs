// Actual Chromium virtual CTAP2 authenticator, real workerd and D1.
// All identities, cookies, and credentials are disposable synthetic fixtures.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import {startLocal} from '../tests/local-runtime.mjs';
import {PROVIDER} from '../tests/synthetic-provider.mjs';
import {readFile} from 'node:fs/promises';
import {decodeBundle} from '../../src/workspace/format.ts';
const APP='http://localhost:8787',CANARY='R7C-LOCAL-SHIPMENT-CANARY-62f0';
const prefix='/api/admin/stepup/',admin='00000000-0000-4000-8000-000000000001',member='00000000-0000-4000-8000-000000000003';
const initialSql="INSERT INTO staging_policy VALUES(1,'http://localhost:8787','localhost'); INSERT INTO staging_audience VALUES('synthetic-admin',1),('synthetic-admin2',1),('synthetic-member',1),('synthetic-disabled',1);";
const fixture=async(name,body={})=>{
 const r=await fetch(APP+'/__r7_test/r7c-'+name,{method:'POST',headers:{'content-type':'application/json','x-local-test':'synthetic-fixture-only'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 return {status:r.status,data:await r.json()};
};
async function request(page,path,data){
 return page.evaluate(async({path,data})=>{
  const s=await fetch('/api/session',{cache:'no-store'}),session=await s.json();
  if(data===undefined&&path==='/api/session')return {status:s.status,data:session};
  const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','x-resiflow-csrf':session.csrf??'0'.repeat(64)},body:JSON.stringify(data),cache:'no-store'});
  return {status:r.status,data:await r.json()};
 },{path,data});
}
async function login(page,who,ok=true){
 await page.goto(APP+'/');await expect(page.locator('#r7-login')).toBeEnabled({timeout:30000});await page.locator('#r7-login').click();
 try{await page.waitForURL(PROVIDER+'/authorize?*');}catch(e){const message=await page.locator('#r7-message').textContent().catch(()=>null);const known=['Penyedia identitas tidak valid','Masuk tidak tersedia. Coba lagi.','Masuk tidak tersedia. Sambungkan kembali.','Respons masuk tidak valid'];console.log('R7C_LOGIN_PHASE '+(known.includes(message)?message:'other-ui-state'));throw e;}await page.locator('#'+who).click();
 await page.waitForURL(u=>u.origin===APP&&u.pathname==='/');
 if(ok){await expect(page.locator('#r7-logout')).toBeEnabled({timeout:30000});await expect(page.locator('#r7-refresh')).toBeEnabled({timeout:30000});assert.equal((await request(page,'/api/session')).status,200);}
 else{await expect(page.locator('#r7-message')).toContainText('Masuk tidak berhasil',{timeout:30000});assert.equal((await request(page,'/api/session')).status,401);}
}
async function register(page,options){
 return page.evaluate(async options=>{
  const c=await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)});
  return c.toJSON();
 },options);
}
async function assertion(page,options,uv='required'){
 return page.evaluate(async({options,uv})=>{
  const o={...options,userVerification:uv};const c=await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(o)});return c.toJSON();
 },{options,uv});
}
const intent={target:member,revision:0,action:'extend',term:'30d',paymentReference:'BANK:R7C-001'};
const fresh=async p=>{const r=await request(p,prefix+'start',{});assert.equal(r.status,200);return r.data;};
const finish=(p,proof)=>request(p,prefix+'finish',proof);
const tamper=(proof,fn)=>{const p=structuredClone(proof);fn(p);return p;};
function editClient(proof,fields){const data=JSON.parse(Buffer.from(proof.response.clientDataJSON,'base64url').toString());Object.assign(data,fields);proof.response.clientDataJSON=Buffer.from(JSON.stringify(data)).toString('base64url');}
function flip(proof,field,index,mask){const b=Buffer.from(proof.response[field],'base64url');b[index]^=mask;proof.response[field]=b.toString('base64url');}
async function token(page){return (await page.context().cookies(APP)).find(c=>c.name==='__Host-rf-session').value;}
test('R7c actual local staging Google-shaped OIDC, virtual WebAuthn and atomic D1 boundary', {timeout:240000},async t=>{
 const runtime=await startLocal('wrangler.security-test.jsonc',initialSql,APP,'wrangler.security-provider-test.jsonc');let browser;
 try{
  browser=await chromium.launch({headless:true});
  const a=await browser.newContext(),m=await browser.newContext({acceptDownloads:true}),denied=await browser.newContext(),a2=await browser.newContext();
  const network=[];for(const c of [a,m,denied,a2])c.on('request',r=>network.push({url:r.url(),body:r.postData()??''}));
  async function phase(name,fn){let passed=false;await t.test(name,async()=>{await fn();passed=true;});if(!passed)throw Error('Required R7c phase failed: '+name);}
  const p=await a.newPage(),mp=await m.newPage(),dp=await denied.newPage(),p2=await a2.newPage();
  const cdp=await a.newCDPSession(p);await cdp.send('WebAuthn.enable');const {authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await phase('audience deny before account/session creation and owner policy cannot be removed',async()=>{
   assert.deepEqual(await fixture('policy-check'),{status:200,data:{immutable:true}});
   await login(dp,'other',false);const state=(await fixture('inspect')).data;assert.equal(state[5].n,0);
   await login(mp,'member');assert.equal((await request(mp,prefix+'start',{})).status,403);
   await login(p,'admin');const s=(await request(p,'/api/session')).data;assert.equal(s.accountId,admin);assert.equal(s.stepUpRequired,true);
   assert.equal((await request(p,'/api/admin/accounts',{after:null})).status,403);
   assert.equal((await request(p,'/api/admin/preview',intent)).status,403);
   assert.equal((await request(p,prefix+'start',{})).status,403); // no enrollment
  });
  await phase('owner-controlled verified registration with actual browser credential, no public enrollment endpoint',async()=>{
   const start=await fixture('enroll-start');assert.equal(start.status,200);
   const registered=await register(p,start.data);
   const r=await fixture('enroll-finish',registered);assert.equal(r.status,200);assert.equal(r.data.id,registered.id);
   assert.equal((await fixture('enroll-finish',registered)).status,400);
   assert.equal((await request(p,'/api/admin/stepup/enroll',{})).status,404);
   const before=await fixture('credential-state');assert.equal(before.data.active,1);
  });
  await phase('forged origin, challenge, cross-origin, RP hash, signature, credential and UP/UV rejected',async()=>{
   const opts=await fresh(p),proof=await assertion(p,opts);
   for(const bad of [
    tamper(proof,x=>editClient(x,{origin:'https://wrong.example'})),
    tamper(proof,x=>editClient(x,{challenge:'wrong'})),
    tamper(proof,x=>editClient(x,{crossOrigin:true,topOrigin:'https://wrong.example'})),
    tamper(proof,x=>flip(x,'authenticatorData',0,1)),
    tamper(proof,x=>flip(x,'signature',5,1)),
    tamper(proof,x=>{x.id=x.rawId='A'.repeat(43)}),
    tamper(proof,x=>flip(x,'authenticatorData',32,1))
   ])assert.equal((await finish(p,bad)).status,401);
   await cdp.send('WebAuthn.setUserVerified',{authenticatorId,isUserVerified:false});
   const noUv=await assertion(p,await fresh(p),'discouraged');assert.equal(Buffer.from(noUv.response.authenticatorData,'base64url')[32]&4,0);
   assert.equal((await finish(p,noUv)).status,401);
   await cdp.send('WebAuthn.setUserVerified',{authenticatorId,isUserVerified:true});
   assert.equal((await fixture('inspect')).data[0].n,0);
  });
  await phase('one-time challenge, actual UV, concurrent finish, session binding and expiry',async()=>{
   const opts=await fresh(p),proof=await assertion(p,opts);
   await login(p2,'stale');assert.equal((await finish(p2,proof)).status,401);
   const raced=await Promise.all([finish(p,proof),finish(p,proof)]);
   assert.equal(raced.filter(x=>x.status===200).length,1);assert.ok(raced.every(x=>[200,401,409].includes(x.status)));
   assert.equal((await finish(p,proof)).status,401);
   assert.equal((await request(p2,'/api/admin/preview',intent)).status,403);
   assert.equal((await fixture('inspect')).data[2].n,0);
   await fixture('expire-proof');const expired=await assertion(p,await fresh(p));await fixture('expire');
   assert.equal((await finish(p,expired)).status,401);assert.equal((await request(p,'/api/admin/preview',intent)).status,403);
  });
  await phase('actual commercial browser UI step-up, guarded membership receipt and denied replay',async()=>{
   await expect(p.locator('#r7c-admin-stepup')).toBeVisible({timeout:30000});await p.locator('#r7c-admin-stepup').click();
   await expect(p.locator('#r7-admin-status')).toContainText('Autentikasi admin terverifikasi',{timeout:30000});
   await p.locator('#r7-admin-load').click();await expect(p.locator('#r7-admin-status')).toContainText('Daftar akun dibaca');
   await p.locator('#r7-admin-target').selectOption(member);await p.locator('#r7-admin-ref').fill('BANK:R7C-001');
   await p.locator('#r7-admin-preview').click();await expect(p.locator('#r7-admin-preview-result')).toBeVisible();
   p.once('dialog',d=>d.accept());await p.locator('#r7-admin-commit').click();await expect(p.locator('#r7-admin-status')).toContainText('Tersimpan · bukti',{timeout:30000});
   const state=(await fixture('inspect')).data;assert.equal(state[3].n,1);assert.equal(state[4].revision,1);
   const session=(await request(mp,'/api/session')).data;assert.equal(session.entitled,true);
  });
  let savedWorkspace;
  async function workspaceReady(){
   await expect(mp.locator('#r7-profile')).toBeEnabled({timeout:30000});await mp.locator('#r7-profile').selectOption('acct-'+member);
   await expect(mp.locator('#r2-current-profile')).toHaveText('acct-'+member);
   const details=mp.locator('.r2-workspace > details');if(!await details.evaluate(e=>e.open))await details.locator(':scope > summary').click();
   await expect(mp.locator('#r2-parser')).toContainText('Pemroses PDF lokal siap',{timeout:30000});
  }
  async function exportWorkspace(){const download=mp.waitForEvent('download',{timeout:30000});await expect(mp.locator('#r2-download')).toBeEnabled();await mp.locator('#r2-download').click();const file=await(await download).path();assert.ok(file);return decodeBundle(new Uint8Array(await readFile(file)));}
  await phase('actual staging browser offline install and bounded paid-work grant',async()=>{
   await mp.locator('#r7-refresh').click();await expect(mp.locator('#r7-account-status')).toContainText('Keanggotaan terverifikasi',{timeout:30000});
   // Installation is deliberately user initiated in OfflineStatus. Exercise the real
   // button and bounded status checks, never wait on ready for an unregistered worker.
   await expect(mp.locator('#r6-offline')).toBeEnabled({timeout:30000});await mp.locator('#r6-offline').click();
   await expect(mp.locator('#r6-offline-status')).toContainText('Aset siap',{timeout:90000});
   await mp.reload({timeout:30000});await expect(mp.locator('#r6-offline-status')).toContainText('Cache aplikasi aktif',{timeout:30000});
   await m.setOffline(true);
   try{
    await mp.reload({timeout:30000});await expect(mp.locator('#r6-offline-status')).toContainText('Offline',{timeout:30000});
    assert.equal(await mp.evaluate(()=>navigator.onLine),false);assert.equal(await mp.evaluate(()=>!!navigator.serviceWorker.controller),true);
    await workspaceReady();
    await expect(mp.locator('#r2-create')).toBeEnabled({timeout:30000});await mp.locator('#r2-name').fill(CANARY);await mp.locator('#r2-create').click();await expect(mp.locator('#r2-status')).toContainText('Revisi 0');
    await mp.locator('#r2-add-batch').click();await expect(mp.locator('#r2-status')).toContainText('Revisi 1');
    const id=await mp.locator('#r2-select').inputValue();assert.ok(id);savedWorkspace=await exportWorkspace();
    assert.equal(savedWorkspace.workspace.snapshot.workspaceId,id);
    const keys=await mp.evaluate(async()=>{const out=[];for(const name of await caches.keys())for(const q of await(await caches.open(name)).keys())out.push(new URL(q.url).pathname);return out;});
    assert.ok(keys.length>10);assert.ok(keys.every(path=>/^\/(assets|pdf-assets|icons)\//.test(path)||['/index.html','/manifest.webmanifest'].includes(path)));
    console.log('R7C_OFFLINE actual user-initiated verified install, controlled offline reload, local workspace commit and archive; '+keys.length+' allowlisted cache entries');
   }finally{await m.setOffline(false);}
  });
  await phase('actual DB write guard rejects expired proof even when original Google freshness is recent',async()=>{
   const preview=await request(p,'/api/admin/preview',{target:member,revision:1,action:'suspend'});assert.equal(preview.status,200);
   await fixture('expire-proof');const op={operationId:crypto.randomUUID(),previewId:preview.data.previewId};
   assert.equal((await request(p,'/api/admin/commit',op)).status,403);
   assert.equal((await fixture('direct-guard',{...op,token:await token(p)})).status,409);
   const state=(await fixture('inspect')).data;assert.equal(state[3].n,1);assert.equal(state[4].revision,1);
  });
  await phase('audience revocation denies live session and re-enable cannot revive old session',async()=>{
   await fixture('revoke-audience');assert.equal((await request(mp,'/api/session')).status,401);
   await mp.locator('#r7-refresh').click();await expect(mp.locator('#r2-create')).toBeDisabled({timeout:30000});
   assert.ok(savedWorkspace);await workspaceReady();await mp.locator('#r2-select').selectOption(savedWorkspace.workspace.snapshot.workspaceId);
   const recovered=await exportWorkspace();assert.deepEqual(recovered.workspace.snapshot,savedWorkspace.workspace.snapshot);assert.deepEqual(recovered.blobs,savedWorkspace.blobs);
   console.log('R7C_DENIAL_RECOVERY exact offline archive snapshot and blobs retained after audience denial');
   await fixture('restore-audience');assert.equal((await request(mp,'/api/session')).status,401);
   await login(mp,'member');assert.equal((await request(mp,'/api/session')).data.entitled,true);
  });
  await phase('role and credential revocation invalidate proof, old auth generation is denied',async()=>{
   assert.equal((await finish(p,await assertion(p,await fresh(p)))).status,200);
   const preview=await request(p,'/api/admin/preview',{target:member,revision:1,action:'suspend'});assert.equal(preview.status,200);
   const priorToken=await token(p);await fixture('revoke-role');
   assert.equal((await request(p,'/api/session')).status,401);
   assert.equal((await fixture('direct-guard',{token:priorToken,previewId:preview.data.previewId,operationId:crypto.randomUUID()})).status,409);
   await fixture('restore-role');assert.equal((await request(p,'/api/session')).status,401);
   await login(p,'stale');assert.equal((await finish(p,await assertion(p,await fresh(p)))).status,200);
   await fixture('revoke-credential');assert.equal((await request(p,'/api/admin/preview',{target:member,revision:1,action:'suspend'})).status,403);
   assert.equal((await request(p,prefix+'start',{})).status,403);
   await fixture('old-generation');const old=await fetch(APP+'/api/session',{headers:{Cookie:'__Host-rf-session='+'8'.repeat(64)},redirect:'manual'});assert.equal(old.status,401);
   const state=(await fixture('inspect')).data;assert.equal(state[0].n,0);assert.equal(state[2].n,0);assert.equal(state[3].n,1);
  });
  const stats=await runtime.provider.stats();assert.equal(stats.privacyFailures,0);assert.equal(stats.unexpectedCredentials,0);
  assert.ok(network.every(r=>!r.url.includes(CANARY)&&!r.body.includes(CANARY)),'shipment canary sent to network');
  console.log('R7C_BROWSER actual Chromium virtual CTAP2 registration and assertions; D1 audience, proof, transaction and revocation; local offline work and archive recovery; shipment canary absent from '+network.length+' requests; no provider credential violation');
 }finally{await browser?.close();await runtime.close();}
});
