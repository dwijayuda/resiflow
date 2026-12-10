import {actor,admin,commit,createPreview,revoke,snapshot,touch,listAccounts,type Env,type Actor} from './db.ts';
import {checkCsrf,csrfToken} from './auth.ts';
import {requireValue,Rejected} from './policy.ts';
import {prepare,start,callback,cancel} from './oidc.ts';
import {googleProvider,type Provider} from './provider.ts';

const security={'Cache-Control':'no-store','Content-Type':'application/json;charset=utf-8','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",'Permissions-Policy':'camera=(), microphone=(), geolocation=()'};
function json(body:unknown,status=200,extra:Record<string,string>={}){return new Response(JSON.stringify(body),{status,headers:{...security,...extra}});}
async function body(request:Request):Promise<unknown>{
 requireValue(request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()==='application/json',415,'unsupported_media_type');
 const length=request.headers.get('content-length');if(length!==null)requireValue(/^\d+$/.test(length)&&Number(length)<=4096,413,'body_too_large');
 const reader=request.body?.getReader();requireValue(reader);let count=0;const chunks:Uint8Array[]=[];let timedOut=false;const timeout=setTimeout(()=>{timedOut=true;void reader.cancel().catch(()=>{});},5000);
 try{while(true){const {done,value}=await reader.read();if(timedOut)throw new Rejected(408,'request_timeout');if(done)break;count+=value.byteLength;if(count>4096){await reader.cancel();throw new Rejected(413,'body_too_large');}chunks.push(value);}}finally{clearTimeout(timeout);reader.releaseLock();}
 const bytes=new Uint8Array(count);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));}catch{throw new Rejected(400,'invalid_request');}
}
const routes=new Map<string,string>([['/api/session','GET'],['/api/session/refresh','POST'],['/api/logout','POST'],['/api/admin/preview','POST'],['/api/admin/commit','POST'],['/api/admin/accounts','POST'],['/auth/prepare','POST'],['/auth/cancel','POST'],['/auth/start','POST'],['/auth/callback','GET']]);
export type SecurityExtension={before:(env:Env)=>Promise<void>;routes:ReadonlyMap<string,string>;handle:(path:string,env:Env,a:Actor,payload:unknown)=>Promise<unknown>};
export function createWorker(providerFactory:(env:Env)=>Provider|null=googleProvider,extension?:SecurityExtension){return {async fetch(request:Request,env:Env):Promise<Response>{
 let callbackNavigation=false;
 try{
  const url=new URL(request.url);requireValue(env.APP_ORIGIN&&url.origin===env.APP_ORIGIN,403,'forbidden');
  requireValue(!url.pathname.includes('%')&&!url.pathname.includes('\\')&&!url.pathname.includes('//'),404,'not_found');
  const expected=routes.get(url.pathname)??extension?.routes.get(url.pathname);requireValue(expected,404,'not_found');requireValue(expected===request.method,405,'method_not_allowed');
  callbackNavigation=url.pathname==='/auth/callback'&&request.headers.get('sec-fetch-mode')==='navigate';
  requireValue(!url.search||url.pathname==='/auth/callback',400,'invalid_request');
  requireValue(env.RATE_LIMIT,503,'configuration_unavailable');
  requireValue((await env.RATE_LIMIT.limit({key:'route:'+url.pathname})).success,429,'rate_limited');
  if(extension)await extension.before(env);
  else requireValue(!(await env.DB.prepare('SELECT id FROM staging_policy WHERE id=1').first()),503,'configuration_unavailable');
  if(url.pathname.startsWith('/auth/')){
   const provider=providerFactory(env);requireValue(provider,503,'authentication_not_available');
   if(url.pathname==='/auth/callback'){
    const cookie=await callback(request,env,provider);
    return new Response(null,{status:303,headers:{...security,'Location':env.APP_ORIGIN+'/','Set-Cookie':cookie}});
   }
   requireValue(request.headers.get('origin')===env.APP_ORIGIN&&request.headers.get('x-resiflow-auth')==='1',403,'forbidden');
   const payload=await body(request);
   if(url.pathname==='/auth/prepare'){const prepared=await prepare(request,env,payload);return json(prepared.value,200,prepared.cookie?{'Set-Cookie':prepared.cookie}:{});}
   if(url.pathname==='/auth/cancel')return json(await cancel(request,env,payload));
   return json(await start(request,env,provider,payload));
  }
  requireValue(env.CSRF_KEY&&/^[0-9a-f]{64}$/.test(env.CSRF_KEY),503,'configuration_unavailable');
  const a=await actor(request,env);
  requireValue((await env.RATE_LIMIT.limit({key:'actor:'+a.account_id+':'+url.pathname})).success,429,'rate_limited');
  if(request.method==='GET')return json({...await snapshot(a,env),csrf:await csrfToken(env.CSRF_KEY,a.token)});
  requireValue(request.headers.get('origin')===env.APP_ORIGIN,403,'forbidden');
  await checkCsrf(env.CSRF_KEY,a.token,request.headers.get('x-resiflow-csrf'));
  const payload=await body(request);
  if(extension?.routes.has(url.pathname))return json(await extension.handle(url.pathname,env,a,payload));
  if(url.pathname==='/api/admin/accounts')return json(await listAccounts(env,request,a,payload));
  if(url.pathname==='/api/admin/preview')return json(await createPreview(env,a,payload));
  if(url.pathname==='/api/admin/commit')return json(await commit(env,request,a,payload));
  requireValue(payload!==null&&typeof payload==='object'&&!Array.isArray(payload)&&Object.keys(payload).length===0,400,'invalid_request');
  if(url.pathname==='/api/session/refresh'){await touch(env,a);const next=await actor(request,env);return json({...await snapshot(next,env),csrf:await csrfToken(env.CSRF_KEY,next.token)});}
  if(url.pathname==='/api/logout'){await revoke(env,a);return json({revoked:true});} // Revoked cookie is inert; a delayed logout response must never clear a newer login.
  throw new Rejected(404,'not_found');
 }catch(e){
  // Only an already host/method-validated navigation may redirect. No input,
  // provider error, code or state reflected. Diagnostic clients keep statuses.
  if(callbackNavigation)return new Response(null,{status:303,headers:{...security,Location:env.APP_ORIGIN+'/#r7-auth-failed'}});
  if(e instanceof Rejected)return json({error:e.code},e.status);return json({error:'service_unavailable'},503);}
}};}
export default createWorker();
