// Test-only OIDC authority. Separate workerd service, no app DB/bindings.
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
const DEFAULT_APP='http://127.0.0.1:8787',PROVIDER='http://127.0.0.2:8788',CLIENT='synthetic-client',SECRET='synthetic-secret-only';
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
async function digest(v:string){return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
type Flow={state:string;nonce:string;challenge:string};
const requests=new Map<string,Flow>(),codes=new Map<string,Flow&{subject:string}>();
let exchanges=0,privacyFailures=0,jwksRequests=0,redirects=0,redirectArrivals=0,lastToken='none',lastStage='none';
const subjects=['member','admin','other','disabled','stale','badnonce','denied','unavailable','redirect'];
async function generate(){const {privateKey,publicKey}=await generateKeyPair('RS256');return {privateKey,jwk:{...await exportJWK(publicKey),kid:'synthetic-provider-key',alg:'RS256',use:'sig'}};}
let signing:ReturnType<typeof generate>|undefined;
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const json=(status:number,v:unknown)=>new Response(JSON.stringify(v),{status,headers:{...headers,'Content-Type':'application/json'}});
const redirect=(u:string)=>new Response(null,{status:303,headers:{...headers,Location:u}});
export default {async fetch(req:Request,env:{APP_ORIGIN?:string}){
 try{
  const APP=env.APP_ORIGIN??DEFAULT_APP;if(![DEFAULT_APP,'http://localhost:8787'].includes(APP))return json(503,{error:'fixture_origin'});
  const u=new URL(req.url);if(req.headers.has('cookie')||req.headers.has('authorization')){privacyFailures++;return json(400,{error:'unexpected_credentials'});}
  if(req.method==='GET'&&u.pathname==='/stats')return json(200,{exchanges,privacyFailures,jwksRequests,redirects,redirectArrivals,lastToken,lastStage});
  if(u.pathname==='/redirect-sink'){redirectArrivals++;return json(500,{error:'redirect_should_not_be_followed'});}
  if(req.method==='GET'&&u.pathname==='/jwks'){jwksRequests++;lastStage='jwks-key';const keys=await(signing??=generate());lastStage='jwks-ok';return json(200,{keys:[keys.jwk]});}
  if(req.method==='GET'&&u.pathname==='/authorize'){
   const p=u.searchParams;
   if(p.get('client_id')!==CLIENT||p.get('redirect_uri')!==APP+'/auth/callback'||p.get('response_type')!=='code'||p.get('scope')!=='openid email'||p.get('code_challenge_method')!=='S256'||!/^[-_A-Za-z0-9]{43}$/.test(p.get('code_challenge')??'')||!(/^[0-9a-f]{64}$/.test(p.get('state')??'')&&/^[0-9a-f]{64}$/.test(p.get('nonce')??'')))return json(400,{error:'invalid_request'});
   if(requests.size>=100)return json(429,{error:'fixture_limit'});
   const id=random();requests.set(id,{state:p.get('state')!,nonce:p.get('nonce')!,challenge:p.get('code_challenge')!});
   return new Response('<!doctype html><html lang="en"><title>Synthetic identity provider</title><h1>Synthetic accounts only</h1>'+subjects.map(s=>'<p><a id="'+s+'" href="/approve?id='+id+'&amp;subject='+s+'">'+s+'</a></p>').join(''),{headers:{...headers,'Content-Type':'text/html;charset=utf-8','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"}});
  }
  if(req.method==='GET'&&u.pathname==='/approve'){
   const id=u.searchParams.get('id')??'',subject=u.searchParams.get('subject')??'',flow=requests.get(id);
   if(!flow||!subjects.includes(subject))return json(400,{error:'invalid_request'});requests.delete(id);
   const target=new URL(APP+'/auth/callback');target.searchParams.set('state',flow.state);
   if(subject==='denied'){target.searchParams.set('error','access_denied');target.searchParams.set('error_description','SYNTHETIC_SECRET_DESCRIPTION');return redirect(target.toString());}
   const code=random();codes.set(code,{...flow,subject});target.searchParams.set('code',code);return redirect(target.toString());
  }
  if(req.method==='POST'&&u.pathname==='/token'){
   exchanges++;lastToken='content-type';
   if(!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return json(415,{error:'invalid_request'});
   lastToken='read-body';const raw=await req.text();if(raw.length>8192)return json(413,{error:'invalid_request'});
   const p=new URLSearchParams(raw),code=p.get('code')??'',flow=codes.get(code);codes.delete(code);
   lastToken=!flow?'missing-code':p.get('client_id')!==CLIENT||p.get('client_secret')!==SECRET?'client':p.get('redirect_uri')!==APP+'/auth/callback'?'redirect':p.get('grant_type')!=='authorization_code'?'grant':await digest(p.get('code_verifier')??'')!==flow.challenge?'pkce':'validated';
   if(lastToken!=='validated')return json(400,{error:'invalid_grant'});
   if(!flow)return json(400,{error:'invalid_grant'});
   if(flow.subject==='unavailable'){lastToken='synthetic-outage';return json(503,{error:'synthetic_outage'});}
   if(flow.subject==='redirect'){redirects++;lastToken='synthetic-redirect';return new Response(null,{status:307,headers:{...headers,Location:PROVIDER+'/redirect-sink'}});}
   lastToken='generate-key';const keys=await(signing??=generate()),now=Math.floor(Date.now()/1000),subject=flow.subject==='stale'?'admin':flow.subject;
   lastToken='sign-token';const token=await new SignJWT({iss:'https://accounts.google.com',aud:CLIENT,sub:'synthetic-'+subject,nonce:flow.subject==='badnonce'?'wrong':flow.nonce,iat:now,exp:now+300,auth_time:flow.subject==='stale'?now-1800:now,email:subject+'@example.invalid',email_verified:true}).setProtectedHeader({alg:'RS256',kid:keys.jwk.kid}).sign(keys.privateKey);
   lastToken='ok';return json(200,{id_token:token,access_token:'synthetic-discarded',token_type:'Bearer',expires_in:300});
  }
  return json(404,{error:'not_found'});
 }catch{return json(500,{error:'synthetic_failure'});}
}};
