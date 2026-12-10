import {createLocalJWKSet,type JSONWebKeySet} from 'jose';
import {verifyGoogleIdToken,type Identity} from './auth.ts';
import {requireValue,Rejected} from './policy.ts';
import type {Env} from './db.ts';
export type Provider={clientId:string;authorization:string;exchange:(code:string,verifier:string,redirect:string,nonce:string,now:number)=>Promise<Identity>};
type Endpoints={authorization:string;token:string;jwks:string};
type Transport=(url:string,init:RequestInit)=>Promise<Response>;
type Trace=(phase:'token'|'jwks',result:string,status:number|null)=>void;
async function boundedJson(url:string,init:RequestInit,transport:Transport,phase:'token'|'jwks',trace?:Trace):Promise<unknown>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 let stage='transport',status:number|null=null;
 try{
  // Workerd before compatibility date 2026-12-22 rejects redirect:'error'
  // unless explicitly opted in. Manual mode never follows a redirect; reject
  // every non-2xx (and any unexpected followed response) before reading body.
  const response=await transport(url,{...init,redirect:'manual',signal:controller.signal});
  status=response.status;stage='http-status';requireValue(response.ok&&!response.redirected,503,'provider_unavailable');
  stage='content-type';requireValue(response.headers.get('content-type')?.toLowerCase().includes('application/json'),503,'provider_unavailable');
  stage='body-reader';
  const reader=response.body?.getReader();requireValue(reader,503,'provider_unavailable');let n=0;const chunks:Uint8Array[]=[];
  stage='body-read';try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>65536){stage='body-limit';await reader.cancel();throw new Rejected(503,'provider_unavailable');}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(n);let i=0;for(const c of chunks){bytes.set(c,i);i+=c.byteLength;}
  stage='json-decode';const decoded=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));trace?.(phase,'ok',status);return decoded;
 }catch{trace?.(phase,stage,status);throw new Rejected(503,'provider_unavailable');}finally{clearTimeout(timer);}
}
// Endpoints are fixed by entrypoint, never selected by a request, claim, or env URL.
export function makeProvider(endpoints:Endpoints,clientId:string,clientSecret:string,transport:Transport=(url,init)=>fetch(url,init),trace?:Trace):Provider{
 return {clientId,authorization:endpoints.authorization,async exchange(code,verifier,redirect,nonce,now){
  const tokens=await boundedJson(endpoints.token,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code,code_verifier:verifier,redirect_uri:redirect,client_id:clientId,client_secret:clientSecret}).toString()},transport,'token',trace) as {id_token?:unknown};
  requireValue(tokens&&typeof tokens.id_token==='string'&&tokens.id_token.length<=16384,401,'invalid_identity');
  const jwks=await boundedJson(endpoints.jwks,{method:'GET'},transport,'jwks',trace) as JSONWebKeySet;
  requireValue(jwks&&Array.isArray(jwks.keys)&&jwks.keys.length>0&&jwks.keys.length<=32,503,'provider_unavailable');
  return verifyGoogleIdToken(tokens.id_token,createLocalJWKSet(jwks),clientId,nonce,now);
 }};
}
export function googleProvider(env:Env):Provider|null{
 if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||!env.APP_ORIGIN.startsWith('https://'))return null;
 if(!/^[A-Za-z0-9._-]{1,255}\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID))return null;
 return makeProvider({authorization:'https://accounts.google.com/o/oauth2/v2/auth',token:'https://oauth2.googleapis.com/token',jwks:'https://www.googleapis.com/oauth2/v3/certs'},env.GOOGLE_CLIENT_ID,env.GOOGLE_CLIENT_SECRET);
}
