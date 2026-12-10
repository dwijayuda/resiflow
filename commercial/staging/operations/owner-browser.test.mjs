// Synthetic localhost ceremony, actual Chromium virtual authenticators.
// No page or credential is deployed or persisted.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {chromium,expect} from '@playwright/test';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {beginOwnerEnrollment,revokeCredential} from './owner.mjs';
import {digest} from './core.mjs';
import {admin} from './fixtures.mjs';
test('owner page and verifier: two independent virtual CTAP2 credentials, one-use, expiry, authority changes, atomic enrollment and lost-primary recovery', {timeout:120000},async()=>{
 const html=await readFile(new URL('./owner-capture.html',import.meta.url)),js=await readFile(new URL('./owner-capture.js',import.meta.url));
 const server=createServer((req,res)=>{
  const body=req.url==='/'?html:req.url==='/owner-capture.js'?js:null;
  if(req.method!=='GET'||!body){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'content-type':req.url==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; script-src 'self'; connect-src 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'"});res.end(body);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://localhost:'+server.address().port;
 const db=new DatabaseSync(':memory:');let browser;
 try{
  for(const n of ['0001_commercial.sql','0002_oidc.sql','0003_staging_security.sql'])db.exec(await readFile('migrations/'+n,'utf8'));
  db.prepare('INSERT INTO staging_policy VALUES(1,?,?)').run(origin,'localhost');
  db.prepare('INSERT INTO staging_audience VALUES(?,1)').run('synthetic-owner');
  db.prepare("INSERT INTO accounts(id,issuer,subject,created_at) VALUES(?,'https://accounts.google.com',?,unixepoch())").run(admin,'synthetic-owner');
  db.prepare('INSERT INTO admin_roles VALUES(?,1)').run(admin);
  let known=[],retired=[],revision=digest('synthetic-authority'),time=Date.now(),authorityAllowed=true;
  const current=async()=>({origin,accountId:admin,subject:'synthetic-owner',roleActive:authorityAllowed,audienceEnabled:true,accountEnabled:true,ownerReviewRef:'SYNTHETIC-only-review',revision,knownCredentialIds:[...known],retiredCredentialIds:[...retired]});
  const begin=()=>beginOwnerEnrollment(current,{localFixture:true,clock:()=>time});
  browser=await chromium.launch({headless:true});
  const contexts=await Promise.all([browser.newContext({acceptDownloads:true}),browser.newContext({acceptDownloads:true})]);
  const pages=await Promise.all(contexts.map(c=>c.newPage()));
  const network=[];for(const context of contexts)context.on('request',r=>network.push([r.url(),r.method(),r.postData()]));
  for(let i=0;i<2;i++){const cdp=await contexts[i].newCDPSession(pages[i]);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});}
  async function capture(page,options){
   await page.goto(origin+'/');
   await page.locator('#options').setInputFiles({name:'options.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({origin:'https://wrong.example.invalid',options}))});
   await expect(page.locator('#status')).toHaveText('Options rejected.');
   await expect(page.locator('#register')).toBeDisabled();
   await page.locator('#options').setInputFiles({name:'options.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({origin,options}))});
   await expect(page.locator('#register')).toBeEnabled();const saved=page.waitForEvent('download',{timeout:15000});await page.locator('#register').click();
   const response=JSON.parse(await readFile(await(await saved).path(),'utf8'));await expect(page.locator('#status')).toContainText('Response saved');return response;
  }
  authorityAllowed=false;await assert.rejects(begin(),/owner_authority_denied/);authorityAllowed=true;
  const expired=await begin();time+=120001;await assert.rejects(expired.finish({}),/ceremony_expired/);await assert.rejects(expired.finish({}),/ceremony_consumed/);
  const stale=await begin();revision=digest('changed-authority');await assert.rejects(stale.finish({}),/authority_changed/);
  const first=await begin(),r1=await capture(pages[0],first.options);
  first.options.challenge='X'.repeat(43); // returned options cannot modify server binding
  const raced=await Promise.allSettled([first.finish(r1),first.finish(r1)]);
  assert.equal(raced.filter(x=>x.status==='fulfilled').length,1);assert.match(raced.find(x=>x.status==='rejected').reason.message,/ceremony_consumed/);
  const primary=raced.find(x=>x.status==='fulfilled').value;
  // Guarded insertion must recheck actual current authority, not rely on the verifier.
  db.prepare('UPDATE admin_roles SET active=0 WHERE account_id=?').run(admin);
  assert.equal(db.prepare(primary.sql).run(...primary.params).changes,0);
  db.prepare('UPDATE admin_roles SET active=1 WHERE account_id=?').run(admin);
  assert.equal(db.prepare(primary.sql).run(...primary.params).changes,1);
  assert.throws(()=>db.prepare(primary.sql).run(...primary.params));
  known.push(primary.credentialId);
  const wrongChallenge=await begin();await assert.rejects(wrongChallenge.finish(r1),/registration_rejected/);await assert.rejects(wrongChallenge.finish(r1),/ceremony_consumed/);
  const second=await begin(),r2=await capture(pages[1],second.options),backup=await second.finish(r2);
  assert.notEqual(backup.credentialId,primary.credentialId);assert.equal(db.prepare(backup.sql).run(...backup.params).changes,1);known.push(backup.credentialId);
  // Both credentials independently prove possession via the maintained verifier.
  for(const [page,entry] of [[pages[0],primary],[pages[1],backup]]){
   const row=db.prepare('SELECT * FROM staging_credentials WHERE id=?').get(entry.credentialId);
   const options=await generateAuthenticationOptions({rpID:'localhost',allowCredentials:[{id:entry.credentialId}],userVerification:'required'});
   const response=await page.evaluate(async o=>(await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(o)})).toJSON(),options);
   const verified=await verifyAuthenticationResponse({response,expectedChallenge:options.challenge,expectedOrigin:origin,expectedRPID:'localhost',credential:{id:row.id,publicKey:new Uint8Array(Buffer.from(row.public_key,'base64url')),counter:row.counter},requireUserVerification:true});assert.equal(verified.verified,true);assert.equal(verified.authenticationInfo.userVerified,true);
  }
  const token='a'.repeat(64),generation='synthetic-generation';db.prepare('INSERT INTO sessions(token_hash,account_id,generation,issued_at,expires_at,last_seen) VALUES(?,?,?,unixepoch(),unixepoch()+3600,unixepoch())').run(token,admin,generation);
  db.prepare('INSERT INTO staging_challenges VALUES(?,?,?,?,?,unixepoch()+120)').run(token,admin,generation,primary.credentialId,'x'.repeat(43));
  db.prepare('INSERT INTO staging_proofs VALUES(?,?,?,?,unixepoch(),unixepoch()+900)').run(token,admin,generation,primary.credentialId);
  const revoke=revokeCredential(admin,primary.credentialId);assert.equal(db.prepare(revoke.sql).run(...revoke.params).changes,1);retired.push(primary.credentialId);
  assert.equal(db.prepare('SELECT count(*) n FROM staging_challenges').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM staging_proofs').get().n,0);
  assert.equal(db.prepare('SELECT id FROM staging_credentials WHERE active=1 ORDER BY id LIMIT 1').get().id,backup.credentialId);
  assert.throws(()=>db.prepare('UPDATE staging_credentials SET active=1 WHERE id=?').run(primary.credentialId));
  // Prove the surviving backup actually works AFTER loss and revocation.
  const row=db.prepare('SELECT * FROM staging_credentials WHERE id=?').get(backup.credentialId);
  const options=await generateAuthenticationOptions({rpID:'localhost',allowCredentials:[{id:row.id}],userVerification:'required'});
  const response=await pages[1].evaluate(async o=>(await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(o)})).toJSON(),options);
  const verified=await verifyAuthenticationResponse({response,expectedChallenge:options.challenge,expectedOrigin:origin,expectedRPID:'localhost',credential:{id:row.id,publicKey:new Uint8Array(Buffer.from(row.public_key,'base64url')),counter:row.counter},requireUserVerification:true});
  assert.equal(verified.verified,true);assert.equal(verified.authenticationInfo.userVerified,true);
  db.prepare('INSERT INTO staging_challenges VALUES(?,?,?,?,?,unixepoch()+120)').run(token,admin,generation,row.id,options.challenge);
  db.prepare('INSERT INTO staging_proof_commands(token_hash,account_id,generation,credential_id,challenge,old_counter,old_version,new_counter,backed_up) VALUES(?,?,?,?,?,?,?,?,?)').run(token,admin,generation,row.id,options.challenge,row.counter,row.version,verified.authenticationInfo.newCounter,verified.authenticationInfo.credentialBackedUp?1:0);
  assert.equal(db.prepare('SELECT account_id FROM staging_fresh_proof WHERE token_hash=?').get(token).account_id,admin);
  assert.equal(db.prepare('SELECT credential_id FROM staging_proofs WHERE token_hash=?').get(token).credential_id,row.id);
  assert.equal(db.prepare('SELECT count(*) n FROM staging_challenges').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM staging_proof_commands').get().n,0);
  assert.ok(network.length>=4&&network.every(([u,m,b])=>new URL(u).origin===origin&&['/','/owner-capture.js','/favicon.ico'].includes(new URL(u).pathname)&&m==='GET'&&b===null));
  console.log('R7C_OPS_OWNER two distinct virtual authenticators, actual private page downloads and independent UV assertions, one-use verifier, actual schema guard/revocation and fresh surviving backup proof; no registration upload');
 }finally{await browser?.close();db.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
});
