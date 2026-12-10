import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';

const origin='http://127.0.0.1:8787',config='wrangler.test.jsonc';
const cli=resolve('node_modules/.bin/wrangler');let dir,child,output='',ids,seedTime;
const env={...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'};
for(const key of Object.keys(env))if(/^CLOUDFLARE_|^CF_API_/.test(key))delete env[key];
const token=l=>'__Host-rf-session='+l.repeat(64);
const call=async(path,{method='GET',letter,csrf,body,originHeader=origin,headers={},redirect='manual'}={})=>{
 const h={...headers};if(letter)h.Cookie=token(letter);if(csrf)h['X-Resiflow-CSRF']=csrf;
 if(method==='POST'){h.Origin=originHeader;h['Content-Type']='application/json';}
 const r=await fetch(origin+path,{method,headers:h,body:method==='POST'?JSON.stringify(body??{}):undefined,redirect,signal:AbortSignal.timeout(15000)});
 let data;const text=await r.text();try{data=JSON.parse(text);}catch{data=text;}
 return {status:r.status,data,headers:r.headers};
};
const fixture=async(path,body={})=>{const r=await call('/__r7_test/'+path,{method:'POST',body,headers:{'x-local-test':'synthetic-fixture-only'}});assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
const session=async letter=>{const r=await call('/api/session',{letter});assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
const post=(path,letter,csrf,body,opts={})=>call(path,{method:'POST',letter,csrf,body,...opts});
const preview=(letter,csrf,intent)=>post('/api/admin/preview',letter,csrf,intent);
const commit=(letter,csrf,p,op=randomUUID())=>post('/api/admin/commit',letter,csrf,{previewId:p,operationId:op});
const member=async()=>{const s=await fixture('inspect');return s.memberships.find(m=>m.account_id===ids.member);};
const expectStatus=(r,status)=>assert.equal(r.status,status,JSON.stringify(r.data));
before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rf-r7-workerd-'));
 execFileSync(cli,['d1','migrations','apply','DB','--local','--persist-to',dir,'--config',config],{env,stdio:'inherit',timeout:60000});
 child=spawn(cli,['dev','--local','--ip','127.0.0.1','--port','8787','--persist-to',dir,'--config',config],{env,stdio:['ignore','pipe','pipe']});
 for(const s of [child.stdout,child.stderr])s.on('data',b=>{output=(output+b.toString()).slice(-12000);});
 let ready=false;for(let i=0;i<100;i++){if(child.exitCode!==null)break;try{const r=await fetch(origin+'/api/session',{signal:AbortSignal.timeout(1000)});if(r.status===401){ready=true;break;}}catch{}await delay(250);}
 assert.ok(ready,'local workerd did not start: '+output);const seed=await fixture('seed');ids=seed.ids;seedTime=seed.now;
 console.log('R7_LOCAL_RUNTIME actual wrangler dev/workerd with isolated migrated D1; synthetic fixtures only');
});
after(async()=>{if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),delay(5000)]);if(child.exitCode===null)child.kill('SIGKILL');}if(dir)await rm(dir,{recursive:true,force:true});});
test('R7 actual local routing, no-store, own-account read, deny unknown or unauthorized',async()=>{
 const root=await fetch(origin+'/',{redirect:'manual'});assert.equal(root.status,200);assert.equal(await root.text(),await readFile('../dist/index.html','utf8'));
 const literal=await fetch(origin+'/index.html',{redirect:'manual'});console.log('R7_STATIC_INDEX_STATUS '+literal.status);assert.ok([200,301,302,307,308].includes(literal.status));
 // Actual canonical URL serves exactly the digested index bytes without redirects.
 const canonical=await fetch(origin+'/',{redirect:'error',credentials:'omit'});assert.equal(canonical.status,200);assert.equal(await canonical.text(),await readFile('../dist/index.html','utf8'));
 const sw=await readFile('../dist/sw.js','utf8');assert.match(sw,/path==='\/index\.html'\?'\/':path/);assert.ok(sw.includes("redirect:'error'")&&sw.includes("credentials:'omit'")&&sw.includes('integrity'));
 expectStatus(await call('/missing-asset.js'),404);expectStatus(await call('/api'),404);expectStatus(await call('/api/session',{letter:'e'}),401);expectStatus(await call('/api/session'),401);
 expectStatus(await call('/api/session',{headers:{Cookie:token('c')+'; '+token('a')}}),401);
 const s=await call('/api/session',{letter:'c'});expectStatus(s,200);assert.equal(s.data.accountId,ids.member);assert.equal(s.data.entitled,false);assert.equal(s.headers.get('cache-control'),'no-store');assert.equal(s.headers.get('access-control-allow-origin'),null);
 assert.deepEqual(Object.keys(s.data).sort(),['accountId','admin','csrf','email','entitled','paidThrough','revision','serverTime','status','sessionTag'].sort());
 expectStatus(await call('/api/session?target='+ids.admin,{letter:'c'}),400);
 expectStatus(await call('/auth/start',{method:'POST'}),503);expectStatus(await call('/auth/callback?code=synthetic&state=synthetic'),503);
 const other=await session('f');assert.equal(other.accountId,ids.other);
});
test('R7 CSRF, role and verified auth freshness, exact input allowlist',async()=>{
 const c=await session('c'),a=await session('a'),stale=await session('b'),missing=await session('9');
 const intent={target:ids.member,revision:0,action:'extend',term:'30d',paymentReference:'BANK:SYN-001'};
 expectStatus(await preview('c',c.csrf,intent),403);expectStatus(await preview('b',stale.csrf,intent),403);expectStatus(await preview('9',missing.csrf,intent),403);
 expectStatus(await preview('a','0'.repeat(64),intent),403);expectStatus(await post('/api/admin/preview','a',a.csrf,intent,{originHeader:'https://evil.invalid'}),403);
 expectStatus(await preview('a',a.csrf,{...intent,workspace:'R7_PRIVATE_CANARY'}),400);expectStatus(await preview('a',a.csrf,{...intent,target:ids.disabled}),404);
 expectStatus(await preview('a',a.csrf,{...intent,paymentReference:'x'.repeat(5000)}),413);
 assert.equal((await member()).revision,0);
});
test('R7 guarded D1 commit, fixed preview, idempotent exact retry and duplicate payment',async()=>{
 const a=await session('a'),i={target:ids.member,revision:0,action:'extend',term:'30d',paymentReference:'bank:syn-001'};
 const p=await preview('a',a.csrf,i);expectStatus(p,200);assert.equal(p.data.newPaidThrough,p.data.basis+2592000);
 const op=randomUUID(),r=await commit('a',a.csrf,p.data.previewId,op);expectStatus(r,200);assert.equal(r.data.new_revision,1);assert.equal(r.data.new_expiry,p.data.newPaidThrough);
 const retry=await commit('a',a.csrf,p.data.previewId,op);expectStatus(retry,200);assert.deepEqual(retry.data,r.data);
 expectStatus(await commit('a',a.csrf,randomUUID(),op),409);
 const second=await preview('a',a.csrf,{...i,target:ids.other});expectStatus(second,409);
 const data=await fixture('inspect');assert.equal(data.receipts.length,1);assert.equal(data.inbox[0].n,0);assert.equal((await member()).revision,1);
 const m=await session('c');assert.equal(m.entitled,true);assert.equal(m.paidThrough,r.data.new_expiry);
});
test('R7 concurrent previews, late constraint rollback, stale preview and role revocation',async()=>{
 const a=await session('a'),d=await session('d');
 const intent={target:ids.member,revision:1,action:'extend',term:'12m',paymentReference:'BANK:SYN-002'};
 const p=await preview('a',a.csrf,intent),q=await preview('d',d.csrf,{...intent,paymentReference:'BANK:SYN-003'});
 expectStatus(p,200);expectStatus(q,200);
 const outcomes=await Promise.all([commit('a',a.csrf,p.data.previewId),commit('d',d.csrf,q.data.previewId)]);
 assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);assert.equal((await member()).revision,2);
 // Two different targets have valid previews for one payment reference.
 const ref='BANK:SYN-RACE',one=await preview('a',a.csrf,{target:ids.member,revision:2,action:'extend',term:'30d',paymentReference:ref}),two=await preview('d',d.csrf,{target:ids.other,revision:0,action:'extend',term:'30d',paymentReference:ref});
 expectStatus(one,200);expectStatus(two,200);
 const wins=await Promise.all([commit('a',a.csrf,one.data.previewId),commit('d',d.csrf,two.data.previewId)]);assert.deepEqual(wins.map(r=>r.status).sort(),[200,409]);
 let state=await fixture('inspect');assert.equal(state.receipts.length,3);assert.equal(state.inbox[0].n,0);assert.equal(state.memberships.find(x=>x.account_id===ids.member).revision+state.memberships.find(x=>x.account_id===ids.other).revision,3);
 const m=await member(),expired=await preview('a',a.csrf,{target:ids.member,revision:m.revision,action:'suspend'});expectStatus(expired,200);await fixture('expire-preview',{id:expired.data.previewId});expectStatus(await commit('a',a.csrf,expired.data.previewId),409);
 const revoked=await preview('d',d.csrf,{target:ids.member,revision:m.revision,action:'suspend'});expectStatus(revoked,200);await fixture('revoke-role');expectStatus(await commit('d',d.csrf,revoked.data.previewId),403);
 expectStatus(await call('/__r7_test/guard-command',{method:'POST',headers:{'x-local-test':'synthetic-fixture-only'},body:{operationId:randomUUID(),previewId:revoked.data.previewId,letter:'d'}}),409);
 state=await fixture('inspect');assert.equal(state.receipts.length,3);assert.equal((await member()).revision,m.revision);
});
test('R7 actual D1 abort after receipt insertion rolls back audit, revision and inbox',async()=>{
 const a=await session('a'),m=await member(),before=await fixture('inspect');
 const p=await preview('a',a.csrf,{target:ids.member,revision:m.revision,action:'extend',term:'30d',paymentReference:'BANK:SYN-LATE-ABORT'});expectStatus(p,200);await fixture('late-failure');
 try{const r=await commit('a',a.csrf,p.data.previewId);assert.ok([409,503].includes(r.status));const after=await fixture('inspect');assert.deepEqual(after,before);}
 finally{await fixture('clear-late-failure');}
});
test('R7 suspension preserves expiry, extension does not unsuspend, reinstatement and logout',async()=>{
 const a=await session('a'),m=await member();
 const s=await preview('a',a.csrf,{target:ids.member,revision:m.revision,action:'suspend'});expectStatus(s,200);expectStatus(await commit('a',a.csrf,s.data.previewId),200);
 assert.equal((await session('c')).entitled,false);assert.equal((await member()).paid_through,m.paid_through);
 const p=await preview('a',a.csrf,{target:ids.member,revision:m.revision+1,action:'extend',term:'30d',paymentReference:'BANK:SYN-004'});expectStatus(p,200);expectStatus(await commit('a',a.csrf,p.data.previewId),200);assert.equal((await member()).status,'suspended');
 const i=await preview('a',a.csrf,{target:ids.member,revision:m.revision+2,action:'reinstate'});expectStatus(i,200);expectStatus(await commit('a',a.csrf,i.data.previewId),200);assert.equal((await session('c')).entitled,true);
 const c=await session('c'),logout=await post('/api/logout','c',c.csrf,{});expectStatus(logout,200);assert.equal(logout.headers.get('set-cookie'),null);expectStatus(await call('/api/session',{letter:'c'}),401);
});
test('R7 actual JOSE verification in workerd with signed synthetic Google-shaped claims',async()=>{
 const {privateKey,publicKey}=await generateKeyPair('RS256'),jwk={...await exportJWK(publicKey),kid:'synthetic-key',alg:'RS256',use:'sig'},nonce='n'.repeat(43),now=seedTime;
 const sign=(claims={},header={})=>new SignJWT({iss:'https://accounts.google.com',aud:'synthetic-client',sub:'synthetic-operator',iat:now,exp:now+300,nonce,email:'test@example.invalid',email_verified:true,...claims}).setProtectedHeader({alg:'RS256',kid:'synthetic-key',...header}).sign(privateKey);
 const verify=async(token)=>call('/__r7_test/verify',{method:'POST',headers:{'x-local-test':'synthetic-fixture-only'},body:{token,jwks:{keys:[jwk]},nonce,now}});
 const good=await verify(await sign({auth_time:now-20}));expectStatus(good,200);assert.equal(good.data.verifiedAuthAt,now-20);
 const noFresh=await verify(await sign());expectStatus(noFresh,200);assert.equal(noFresh.data.verifiedAuthAt,null);
 const alias=await verify(await sign({iss:'accounts.google.com',email_verified:false}));expectStatus(alias,200);assert.equal(alias.data.issuer,'https://accounts.google.com');assert.equal(alias.data.email,null);
 for(const wrong of [{iss:'https://evil.invalid'},{aud:'wrong'},{aud:['synthetic-client','other']},{azp:'other'},{nonce:'wrong'},{exp:now-1},{iat:now-3600},{auth_time:now+1000}])expectStatus(await verify(await sign(wrong)),401);
 expectStatus(await verify(await sign({}, {kid:'unknown'})),401);
 const parts=(await sign()).split('.');parts[2]=(parts[2][0]==='A'?'B':'A')+parts[2].slice(1);expectStatus(await verify(parts.join('.')),401);
});

test('R7 local rate limiter bounds anonymous route abuse without exposing account data',async()=>{
 let limited=0;for(let i=0;i<130;i++){const r=await call('/api/session');assert.ok([401,429].includes(r.status));if(r.status===429)limited++;}assert.ok(limited>0,'local rate limiter did not reject any request');console.log('R7_RATE_LIMIT '+limited+' rejected synthetic requests; not a hosted global quota');
});
