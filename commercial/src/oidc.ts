import {csrfToken,checkCsrf,randomToken,sha256,hex} from './auth.ts';
import {object,requireValue,Rejected} from './policy.ts';
import type {Env} from './db.ts';
import type {Provider} from './provider.ts';
const enc=new TextEncoder(),browserName='__Host-rf-browser';
function cookie(request:Request,name:string,optional=false){
 const values=(request.headers.get('cookie')??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'=')).map(v=>v.slice(name.length+1));
 if(optional&&!values.length)return null;
 requireValue(values.length===1&&/^[0-9a-f]{64}$/.test(values[0]),400,'invalid_cookie');return values[0];
}
export function secureCookie(name:string,value:string,age:number){return name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age;}
function config(env:Env){
 requireValue(env.AUTH_GENERATION&&/^[A-Za-z0-9_-]{16,128}$/.test(env.AUTH_GENERATION)&&env.CSRF_KEY&&/^[0-9a-f]{64}$/.test(env.CSRF_KEY)&&env.PKCE_KEY&&/^[0-9a-f]{64}$/.test(env.PKCE_KEY)&&env.PKCE_KEY!==env.CSRF_KEY,503,'configuration_unavailable');
 return {generation:env.AUTH_GENERATION,csrf:env.CSRF_KEY,key:env.PKCE_KEY};
}
async function key(raw:string){return crypto.subtle.importKey('raw',Uint8Array.from(raw.match(/../g)!,v=>parseInt(v,16)),{name:'AES-GCM'},false,['encrypt','decrypt']);}
const aad=(state:string,browser:string,generation:string)=>enc.encode('rf-pkce-v1:'+state+':'+browser+':'+generation);
async function seal(verifier:string,raw:string,state:string,browser:string,generation:string){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 return hex(iv)+':'+hex(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(state,browser,generation)},await key(raw),enc.encode(verifier)));
}
async function unseal(value:string,raw:string,state:string,browser:string,generation:string){
 const [iv,data]=value.split(':');requireValue(/^[0-9a-f]{24}$/.test(iv)&&/^[0-9a-f]{160}$/.test(data),401,'invalid_challenge');
 try{const bytes=(v:string)=>Uint8Array.from(v.match(/../g)!,x=>parseInt(x,16));const verifier=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv),additionalData:aad(state,browser,generation)},await key(raw),bytes(data)));requireValue(/^[0-9a-f]{64}$/.test(verifier),401,'invalid_challenge');return verifier;}catch{throw new Rejected(401,'invalid_challenge');}
}
function origin(request:Request,env:Env){requireValue(request.method==='POST'&&request.headers.get('origin')===env.APP_ORIGIN&&request.headers.get('x-resiflow-auth')==='1',403,'forbidden');}
export async function prepare(request:Request,env:Env,payload:unknown){
 origin(request,env);object(payload,[]);const c=config(env),old=cookie(request,browserName,true),browser=old??randomToken();
 return {value:{csrf:await csrfToken(c.csrf,'browser:'+browser)},cookie:old?undefined:secureCookie(browserName,browser,604800)};
}
export async function start(request:Request,env:Env,provider:Provider,payload:unknown){
 origin(request,env);object(payload,[]);const c=config(env),browser=cookie(request,browserName)!;
 await checkCsrf(c.csrf,'browser:'+browser,request.headers.get('x-resiflow-csrf'));
 const browserHash=await sha256(browser),state=randomToken(),stateHash=await sha256(state),nonce=randomToken(),verifier=randomToken(),prior=cookie(request,'__Host-rf-session',true),priorHash=prior?await sha256(prior):null;
 const protectedVerifier=await seal(verifier,c.key,stateHash,browserHash,c.generation);
 // At most one outstanding flow per browser. Cleanup is bounded and local.
 await env.DB.batch([
  env.DB.prepare('DELETE FROM auth_challenges WHERE browser_hash=? OR state_hash IN(SELECT state_hash FROM auth_challenges WHERE expires_at<=unixepoch() LIMIT 100)').bind(browserHash),
  env.DB.prepare('DELETE FROM browser_flows WHERE browser_hash IN(SELECT browser_hash FROM browser_flows WHERE expires_at<=unixepoch() LIMIT 100)'),
  env.DB.prepare('INSERT INTO browser_flows(browser_hash,state_hash,generation,expires_at,consumed) VALUES(?,?,?,unixepoch()+300,0) ON CONFLICT(browser_hash) DO UPDATE SET state_hash=excluded.state_hash,generation=excluded.generation,expires_at=excluded.expires_at,consumed=0').bind(browserHash,stateHash,c.generation),
  env.DB.prepare('INSERT INTO auth_challenges(state_hash,browser_hash,nonce,verifier_ciphertext,generation,expires_at,prior_token_hash) VALUES(?,?,?,?,?,unixepoch()+300,?)').bind(stateHash,browserHash,nonce,protectedVerifier,c.generation,priorHash)
 ]);
 const url=new URL(provider.authorization),digest=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(verifier)));
 const pkce=btoa(String.fromCharCode(...digest)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
 url.search=new URLSearchParams({client_id:provider.clientId,redirect_uri:env.APP_ORIGIN+'/auth/callback',response_type:'code',scope:'openid email',state,nonce,code_challenge:pkce,code_challenge_method:'S256',access_type:'online',prompt:'select_account',claims:JSON.stringify({id_token:{auth_time:{essential:true}}})}).toString();
 return {authorizationUrl:url.toString(),flowId:stateHash};
}
export async function callback(request:Request,env:Env,provider:Provider){
 const c=config(env),url=new URL(request.url),params=url.searchParams;
 requireValue(url.search.length<=8192&&[...params.keys()].every(k=>['state','code','error','error_description','scope','authuser','prompt','hd','iss'].includes(k))&&[...new Set(params.keys())].every(k=>params.getAll(k).length===1),400,'invalid_callback');
 const state=params.get('state'),code=params.get('code'),error=params.get('error');
 requireValue(state&&/^[0-9a-f]{64}$/.test(state)&&(!!code!==!!error)&&(!code||code.length<=4096),400,'invalid_callback');
 if(params.has('iss'))requireValue(['https://accounts.google.com','accounts.google.com'].includes(params.get('iss')!),401,'invalid_identity');
 const browser=cookie(request,browserName)!,browserHash=await sha256(browser),stateHash=await sha256(state);
 // Consume exactly once atomically before exchange; DELETE RETURNING never returns
 // a challenge belonging to another browser or superseded flow.
 const result=await env.DB.batch([
  env.DB.prepare(`UPDATE browser_flows SET consumed=1 WHERE browser_hash=? AND state_hash=? AND generation=? AND consumed=0 AND expires_at>unixepoch()`).bind(browserHash,stateHash,c.generation),
  env.DB.prepare(`DELETE FROM auth_challenges WHERE state_hash=? AND browser_hash=? AND generation=? AND expires_at>unixepoch() AND EXISTS(SELECT 1 FROM browser_flows WHERE browser_hash=? AND state_hash=? AND generation=? AND consumed=1 AND expires_at>unixepoch()) RETURNING nonce,verifier_ciphertext,prior_token_hash`).bind(stateHash,browserHash,c.generation,browserHash,stateHash,c.generation)
 ]);
 const row=result[1].results[0] as {nonce:string;verifier_ciphertext:string;prior_token_hash:string|null}|undefined;
 requireValue(result[0].meta.changes===1&&row,401,'invalid_challenge');
 try{
 if(error)throw new Rejected(401,'identity_denied');
 const verifier=await unseal(row.verifier_ciphertext,c.key,stateHash,browserHash,c.generation);
 const now=Math.floor(Date.now()/1000),identity=await provider.exchange(code!,verifier,env.APP_ORIGIN+'/auth/callback',row.nonce,now);
 const token=randomToken(),tokenHash=await sha256(token);
 try{await env.DB.prepare('INSERT INTO login_commands(state_hash,browser_hash,generation,token_hash,prior_token_hash,new_account,subject,email,verified_auth_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(stateHash,browserHash,c.generation,tokenHash,row.prior_token_hash,crypto.randomUUID(),identity.subject,identity.email,identity.verifiedAuthAt).run();}catch(e){if(/login_guard|account_disabled/i.test(String(e)))throw new Rejected(401,'invalid_challenge');throw e;}
 return secureCookie('__Host-rf-session',token,604800);
 }catch(e){
  // Only the consumed flow is removed; a newer flow or another browser is not affected.
  await env.DB.prepare('DELETE FROM browser_flows WHERE browser_hash=? AND state_hash=? AND generation=? AND consumed=1').bind(browserHash,stateHash,c.generation).run().catch(()=>{});
  throw e;
 }
}

export async function cancel(request:Request,env:Env,payload:unknown){
 origin(request,env);const o=object(payload,['flowId']);requireValue(typeof o.flowId==='string'&&/^[0-9a-f]{64}$/.test(o.flowId));const flow=o.flowId,c=config(env),browser=cookie(request,browserName)!;await checkCsrf(c.csrf,'browser:'+browser,request.headers.get('x-resiflow-csrf'));const hash=await sha256(browser);
 await env.DB.batch([env.DB.prepare('DELETE FROM auth_challenges WHERE browser_hash=? AND state_hash=?').bind(hash,flow),env.DB.prepare('DELETE FROM browser_flows WHERE browser_hash=? AND state_hash=?').bind(hash,flow),env.DB.prepare('UPDATE sessions SET revoked_at=unixepoch() WHERE browser_hash=? AND login_flow=? AND generation=? AND revoked_at IS NULL').bind(hash,flow,c.generation)]);return {cancelled:true};
}
