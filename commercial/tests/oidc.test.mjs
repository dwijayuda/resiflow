import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {startLocal} from './local-runtime.mjs';
import {APP,PROVIDER} from './synthetic-provider.mjs';
let runtime,ids;
before(async()=>{runtime=await startLocal();ids=runtime.seed.ids;});
after(async()=>{if(runtime){try{console.log('R7_PROVIDER_STATS '+JSON.stringify(await runtime.provider.stats()));console.log(runtime.output().split('\n').filter(x=>x.includes('R7_PROVIDER_PHASE')).join('\n'));}finally{await runtime.close();}}});
class Browser{
 cookies=new Map();
 async call(path,method='GET',body={},extra={}){
  const headers={...extra};if(this.cookies.size)headers.Cookie=[...this.cookies].map(([k,v])=>k+'='+v).join('; ');
  if(method==='POST'){headers.Origin=APP;headers['Content-Type']='application/json';}
  const r=await fetch(APP+path,{method,headers,body:method==='POST'?JSON.stringify(body):undefined,redirect:'manual',signal:AbortSignal.timeout(15000)});
  for(const raw of r.headers.getSetCookie()){const [pair]=raw.split(';'),i=pair.indexOf('=');this.cookies.set(pair.slice(0,i),pair.slice(i+1));}
  const text=await r.text();let data;try{data=JSON.parse(text);}catch{data=text;}
  return {status:r.status,data,headers:r.headers};
 }
 async start(){
  const h={'x-resiflow-auth':'1'},p=await this.call('/auth/prepare','POST',{},h);assert.equal(p.status,200,JSON.stringify(p.data));
  const s=await this.call('/auth/start','POST',{}, {...h,'x-resiflow-csrf':p.data.csrf});assert.equal(s.status,200,JSON.stringify(s.data));
  assert.match(s.data.authorizationUrl,new RegExp('^'+PROVIDER+'/authorize'));assert.match(s.data.flowId,/^[0-9a-f]{64}$/);return s.data;
 }
 async provider(flow,subject){
  const page=await fetch(flow.authorizationUrl,{signal:AbortSignal.timeout(15000)});assert.equal(page.status,200);
  const html=await page.text(),m=html.match(new RegExp('id="'+subject+'" href="([^"]+)"'));assert.ok(m);
  const approved=await fetch(PROVIDER+m[1].replaceAll('&amp;','&'),{redirect:'manual',signal:AbortSignal.timeout(15000)});assert.equal(approved.status,303);
  const u=new URL(approved.headers.get('location'));assert.equal(u.origin,APP);return u.pathname+u.search;
 }
 async login(subject){
  const flow=await this.start(),path=await this.provider(flow,subject),r=await this.call(path);
  assert.equal(r.status,303,JSON.stringify({response:r.data,provider:await runtime.provider.stats(),trace:runtime.output().split('\n').filter(x=>x.includes('R7_PROVIDER_PHASE')).slice(-8)}));assert.equal(r.headers.get('location'),APP+'/');
  const raw=r.headers.getSetCookie().join(';');assert.match(raw,/__Host-rf-session=/);for(const attr of ['Secure','HttpOnly','SameSite=Lax','Path=/'])assert.ok(raw.includes(attr));
  const s=await this.call('/api/session');assert.equal(s.status,200);assert.equal(s.data.sessionTag,flow.flowId);return {flow,path,session:s.data};
 }
}
test('R7 pinned workerd reproduces unsupported redirect mode before transport and accepts manual mode',async()=>{
 const r=await fetch(APP+'/__r7_provider/compat',{headers:{'x-r7-provider-bridge':'local-synthetic-only'},signal:AbortSignal.timeout(10000)});
 assert.equal(r.status,200);const evidence=await r.json();assert.deepEqual(evidence,{constructorRejected:true,fetchRejected:true,manualStatus:200});
 console.log('R7_REDIRECT_COMPAT '+JSON.stringify(evidence));
});
test('R7 full OIDC browser-bound code, S256 exchange, signed token and session rotation in local D1',async()=>{
 const b=new Browser(),login=await b.login('member');assert.equal(login.session.accountId,ids.member);assert.equal(login.session.entitled,false);assert.equal(login.session.admin,false);
 const old=b.cookies.get('__Host-rf-session');assert.equal((await b.call(login.path)).status,401);
 const again=await b.login('member');assert.equal(again.session.accountId,login.session.accountId);assert.notEqual(b.cookies.get('__Host-rf-session'),old);
 const oldBrowser=new Browser();oldBrowser.cookies.set('__Host-rf-session',old);assert.equal((await oldBrowser.call('/api/session')).status,401);
 assert.equal((await b.call('/api/admin/accounts','POST',{after:null},{'x-resiflow-csrf':again.session.csrf})).status,403);
 assert.equal((await b.call('/api/logout','POST',{}, {'x-resiflow-csrf':again.session.csrf})).status,200);
 assert.equal((await b.call('/api/session')).status,401);console.log('R7_OIDC actual local service-binding authorization-code POST, S256 and JOSE; '+(await runtime.provider.stats()).exchanges+' exchanges');
});
test('R7 wrong browser, invalid state, superseded flow, consent denial and replay fail closed',async()=>{
 const b=new Browser(),other=new Browser(),f=await b.start(),path=await b.provider(f,'other'),before=(await runtime.provider.stats()).exchanges;
 await other.start();assert.equal((await other.call(path)).status,401);assert.equal((await runtime.provider.stats()).exchanges,before);
 const wrong=path.replace(/state=[0-9a-f]+/,'state='+'0'.repeat(64));assert.equal((await b.call(wrong)).status,401);
 await b.start();assert.equal((await b.call(path)).status,401);assert.equal((await runtime.provider.stats()).exchanges,before);
 const denied=await b.provider(await b.start(),'denied');assert.equal((await b.call(denied)).status,401);assert.equal((await b.call(denied)).status,401);
 assert.equal((await b.call('/api/session')).status,401);
 const p=await b.call('/auth/start','POST',{}, {'x-resiflow-auth':'1','x-resiflow-csrf':'0'.repeat(64)});assert.equal(p.status,403);
});
test('R7 wrong nonce, disabled identity and stale provider authentication cannot grant admin mutation',async()=>{
 const b=new Browser();
 for(const subject of ['badnonce','disabled']){const path=await b.provider(await b.start(),subject);assert.equal((await b.call(path)).status,401);assert.equal((await b.call('/api/session')).status,401);}
 const stale=(await b.login('stale')).session;assert.equal(stale.admin,true);
 const preview={target:ids.other,revision:0,action:'extend',term:'30d',paymentReference:'BANK:OIDC-001'};
 assert.equal((await b.call('/api/admin/preview','POST',preview,{'x-resiflow-csrf':stale.csrf})).status,403);
 const a=(await b.login('admin')).session;assert.equal(a.admin,true);
 const list=await b.call('/api/admin/accounts','POST',{after:null},{'x-resiflow-csrf':a.csrf});assert.equal(list.status,200);assert.ok(list.data.accounts.some(x=>x.accountId===ids.other));assert.ok(list.data.accounts.every(x=>!('subject'in x)&&!('token_hash'in x)));
 const p=await b.call('/api/admin/preview','POST',preview,{'x-resiflow-csrf':a.csrf});assert.equal(p.status,200,JSON.stringify(p.data));
});
test('R7 logout cancels an outstanding login, no stale response cookie clearing',async()=>{
 const b=new Browser(),s=(await b.login('member')).session,path=await b.provider(await b.start(),'other');
 const r=await b.call('/api/logout','POST',{}, {'x-resiflow-csrf':s.csrf});assert.equal(r.status,200);assert.equal(r.headers.get('set-cookie'),null);
 assert.equal((await b.call(path)).status,401);assert.equal((await b.call('/api/session')).status,401);
 const next=(await b.login('other')).session;assert.equal(next.accountId,ids.other);
});

test('R7 token redirect rejected with no credential forwarding, no JWKS or session issuance',async()=>{
 const b=new Browser(),flow=await b.start(),path=await b.provider(flow,'redirect'),before=await runtime.provider.stats();
 const r=await b.call(path);assert.equal(r.status,503,JSON.stringify(r.data));assert.equal(r.data.error,'provider_unavailable');assert.equal(r.headers.get('set-cookie'),null);
 const after=await runtime.provider.stats();assert.equal(after.exchanges,before.exchanges+1);assert.equal(after.redirects,before.redirects+1);assert.equal(after.redirectArrivals,before.redirectArrivals);assert.equal(after.jwksRequests,before.jwksRequests);assert.equal(after.privacyFailures,0);
 assert.equal((await b.call('/api/session')).status,401);assert.equal((await b.call(path)).status,401);
 console.log('R7_REDIRECT_REJECT 307 token redirect rejected; zero arrivals at destination, no JWKS, no session');
});
