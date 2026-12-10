// Non-shipped synthetic OIDC provider. No Google request, credentials or real identity.
import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
export const APP='http://127.0.0.1:8787',PROVIDER='http://127.0.0.1:8788',CLIENT='synthetic-client',SECRET='synthetic-secret-only';
const digest=v=>createHash('sha256').update(v).digest('base64url'),random=()=>randomBytes(32).toString('hex');
export async function syntheticProvider(){
 const {privateKey,publicKey}=await generateKeyPair('RS256'),jwk={...await exportJWK(publicKey),kid:'synthetic-provider-key',alg:'RS256',use:'sig'};
 const requests=new Map(),codes=new Map();let exchanges=0;
 const subjects=['member','admin','other','disabled','stale','badnonce','denied'];
 const server=createServer(async(req,res)=>{
  const json=(status,v)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(v));};
  const redirect=url=>{res.writeHead(303,{Location:url,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end();};
  try{
   const u=new URL(req.url,PROVIDER);
   if(req.method==='GET'&&u.pathname==='/jwks')return json(200,{keys:[jwk]});
   if(req.method==='GET'&&u.pathname==='/authorize'){
    const p=u.searchParams;
    if(p.get('client_id')!==CLIENT||p.get('redirect_uri')!==APP+'/auth/callback'||p.get('response_type')!=='code'||p.get('scope')!=='openid email'||p.get('code_challenge_method')!=='S256'||!/^[-_A-Za-z0-9]{43}$/.test(p.get('code_challenge')??'')||!(/^[0-9a-f]{64}$/.test(p.get('state')??'')&&/^[0-9a-f]{64}$/.test(p.get('nonce')??'')))return json(400,{error:'invalid_request'});
    const id=random();requests.set(id,{state:p.get('state'),nonce:p.get('nonce'),challenge:p.get('code_challenge')});
    res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
    res.end('<!doctype html><html lang="en"><title>Synthetic identity provider</title><h1>Synthetic accounts only</h1>'+subjects.map(s=>'<p><a id="'+s+'" href="/approve?id='+id+'&amp;subject='+s+'">'+s+'</a></p>').join(''));return;
   }
   if(req.method==='GET'&&u.pathname==='/approve'){
    const id=u.searchParams.get('id'),subject=u.searchParams.get('subject'),flow=requests.get(id);
    if(!flow||!subjects.includes(subject))return json(400,{error:'invalid_request'});requests.delete(id);
    const target=new URL(APP+'/auth/callback');target.searchParams.set('state',flow.state);
    if(subject==='denied'){target.searchParams.set('error','access_denied');return redirect(target.toString());}
    const code=random();codes.set(code,{...flow,subject});target.searchParams.set('code',code);return redirect(target.toString());
   }
   if(req.method==='POST'&&u.pathname==='/token'){
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>8192)return json(413,{error:'invalid_request'});}
    const p=new URLSearchParams(raw),code=p.get('code'),flow=codes.get(code);codes.delete(code);exchanges++;
    if(!flow||p.get('client_id')!==CLIENT||p.get('client_secret')!==SECRET||p.get('redirect_uri')!==APP+'/auth/callback'||p.get('grant_type')!=='authorization_code'||digest(p.get('code_verifier')??'')!==flow.challenge)return json(400,{error:'invalid_grant'});
    const now=Math.floor(Date.now()/1000),subject=flow.subject==='stale'?'admin':flow.subject;
    const token=await new SignJWT({iss:'https://accounts.google.com',aud:CLIENT,sub:'synthetic-'+subject,nonce:flow.subject==='badnonce'?'wrong':flow.nonce,iat:now,exp:now+300,auth_time:flow.subject==='stale'?now-1800:now,email:subject+'@example.invalid',email_verified:true}).setProtectedHeader({alg:'RS256',kid:jwk.kid}).sign(privateKey);
    return json(200,{id_token:token,access_token:'synthetic-discarded',token_type:'Bearer',expires_in:300});
   }
   return json(404,{error:'not_found'});
  }catch{return json(500,{error:'synthetic_failure'});}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(8788,'127.0.0.1',resolve);});
 return {get exchanges(){return exchanges;},close:()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);})};
}
