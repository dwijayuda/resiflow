import {jwtVerify,type JWTVerifyGetKey} from 'jose';
import {requireValue,Rejected} from './policy.ts';

export type Identity={issuer:'https://accounts.google.com';subject:string;email:string|null;verifiedAuthAt:number|null};
const enc=new TextEncoder();
export const hex=(bytes:ArrayBuffer|Uint8Array)=>Array.from(bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
export async function sha256(value:string){return hex(await crypto.subtle.digest('SHA-256',enc.encode(value)));}
export function randomToken(){return hex(crypto.getRandomValues(new Uint8Array(32)));}
export async function csrfToken(key:string,session:string){
 requireValue(/^[0-9a-f]{64}$/.test(key),503,'configuration_unavailable');
 const raw=Uint8Array.from(key.match(/../g)!,v=>parseInt(v,16));
 const k=await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',k,enc.encode('resiflow-csrf-v1:'+session)));
}
export async function checkCsrf(key:string,session:string,provided:string|null){
 requireValue(provided&&/^[0-9a-f]{64}$/.test(provided),403,'forbidden');
 requireValue(/^[0-9a-f]{64}$/.test(key),503,'configuration_unavailable');
 const bytes=Uint8Array.from(key.match(/../g)!,v=>parseInt(v,16));
 const k=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const signature=Uint8Array.from(provided.match(/../g)!,v=>parseInt(v,16));
 requireValue(await crypto.subtle.verify('HMAC',k,signature,enc.encode('resiflow-csrf-v1:'+session)),403,'forbidden');
}
export function sessionCookie(request:Request):string{
 const values=(request.headers.get('cookie')??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-rf-session=')).map(v=>v.slice('__Host-rf-session='.length));
 requireValue(values.length===1&&/^[0-9a-f]{64}$/.test(values[0]),401,'unauthenticated');
 return values[0];
}
// Signature verification is delegated to maintained JOSE; the key resolver is
// constructed by the provider adapter, never by a caller-supplied URL or token header.
// The first checkpoint does not create login sessions: callback is fail-closed.
export async function verifyGoogleIdToken(token:string,key:JWTVerifyGetKey|CryptoKey,clientId:string,nonce:string,now:number):Promise<Identity>{
 requireValue(typeof token==='string'&&token.length<=16384&&clientId.length>0&&nonce.length>=32,401,'invalid_identity');
 try{
  const opts={issuer:['https://accounts.google.com','accounts.google.com'],audience:clientId,algorithms:['RS256'],requiredClaims:['sub','iat','exp','nonce'],clockTolerance:60,maxTokenAge:'10m',currentDate:new Date(now*1000)};
  const {payload,protectedHeader}=typeof key==='function'?await jwtVerify(token,key,opts):await jwtVerify(token,key,opts);
  requireValue(protectedHeader.alg==='RS256'&&typeof protectedHeader.kid==='string'&&protectedHeader.kid.length>0&&protectedHeader.kid.length<=256,401,'invalid_identity');
  requireValue(typeof payload.sub==='string'&&payload.sub.length>0&&payload.sub.length<=255&&payload.nonce===nonce,401,'invalid_identity');
  const audiences=typeof payload.aud==='string'?[payload.aud]:payload.aud;
  requireValue(Array.isArray(audiences)&&audiences.includes(clientId)&&(!('azp'in payload)||payload.azp===clientId)&&(audiences.length===1||payload.azp===clientId),401,'invalid_identity');
  requireValue(Number.isSafeInteger(payload.iat)&&payload.iat!<=now+60&&Number.isSafeInteger(payload.exp)&&payload.exp!>now&&payload.exp!>payload.iat!,401,'invalid_identity');
  let authTime:number|null=null;
  if('auth_time'in payload){requireValue(typeof payload.auth_time==='number'&&Number.isSafeInteger(payload.auth_time)&&payload.auth_time>=0&&payload.auth_time<=now+60&&payload.auth_time<=payload.iat!+60,401,'invalid_identity');authTime=payload.auth_time;}
  const email=payload.email_verified===true&&typeof payload.email==='string'&&payload.email.length<=254&&/^[^\s@]+@[^\s@]+$/.test(payload.email)?payload.email:null;
  return {issuer:'https://accounts.google.com',subject:payload.sub,email,verifiedAuthAt:authTime};
 }catch{throw new Rejected(401,'invalid_identity');}
}
